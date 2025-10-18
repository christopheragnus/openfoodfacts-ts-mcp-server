import * as fs from 'fs-extra';
import * as path from 'path';
import * as crypto from 'crypto';
import axios from 'axios';
import { Config } from '../config';
import { Logger } from '../logger';

/**
 * Metadata interface for dataset information
 */
export interface Metadata {
  sha256: string;
  downloadedAt: Date;
  etag?: string;
  size: number;
}

/**
 * Dataset manager for downloading and caching OpenFoodFacts dataset
 * Ported from Go implementation
 */
export class DatasetManager {
  private parquetUrl: string;
  private parquetPath: string;
  private metadataPath: string;
  private lockPath: string;
  private logger: Logger;
  private config: Config;

  constructor(
    parquetUrl: string,
    parquetPath: string,
    metadataPath: string,
    lockPath: string,
    config: Config,
    logger: Logger
  ) {
    this.parquetUrl = parquetUrl;
    this.parquetPath = parquetPath;
    this.metadataPath = metadataPath;
    this.lockPath = lockPath;
    this.config = config;
    this.logger = logger;
  }

  /**
   * Ensure the dataset is available and up-to-date
   */
  async ensureDataset(): Promise<void> {
    const startTime = Date.now();
    this.logger.info('Ensuring dataset is available', { parquetPath: this.parquetPath });

    // Log the configured parquet URL
    this.logger.info('Configured parquet URL', { parquetUrl: this.parquetUrl });

    // Check if file exists
    if (await fs.pathExists(this.parquetPath)) {
      this.logger.info('Parquet file exists locally', { parquetPath: this.parquetPath });
      
      // File exists, check if we should skip remote checks
      if (this.config.disableRemoteCheck) {
        this.logger.info('Remote checks disabled, using local dataset', {
          duration: Date.now() - startTime
        });
        return;
      }

      // File exists, check if up-to-date
      const upToDate = await this.isUpToDate();
      if (upToDate) {
        this.logger.info('Dataset is up-to-date', { duration: Date.now() - startTime });
        return;
      }
    } else {
      this.logger.warn('Parquet file does not exist locally', { parquetPath: this.parquetPath });
    }

    // Need to download
    this.logger.info('Starting dataset download');
    await this.downloadWithLock();
    
    this.logger.info('Dataset ensured', { duration: Date.now() - startTime });
  }

  /**
   * Check if the local dataset is up-to-date with the remote
   */
  private async isUpToDate(): Promise<boolean> {
    const startTime = Date.now();
    this.logger.debug('Checking if dataset is up-to-date');

    try {
      // Load local metadata
      let localMeta: Metadata | null = null;
      try {
        localMeta = await this.loadMetadata();
      } catch (error) {
        this.logger.debug('No local metadata found, attempting to generate from existing file', { 
          error: (error as Error).message 
        });

        // If metadata is missing but file exists, try to generate metadata
        if (await fs.pathExists(this.parquetPath)) {
          this.logger.info('Parquet file exists without metadata, generating metadata from existing file');
          localMeta = await this.generateMetadataForExistingFile();
          
          // Save the generated metadata
          try {
            await this.saveMetadata(localMeta);
            this.logger.info('Generated and saved metadata for existing file');
          } catch (saveError) {
            this.logger.warn('Failed to save generated metadata', { 
              error: (saveError as Error).message 
            });
          }
        }
      }

      if (!localMeta) {
        return false;
      }

      // Get remote metadata
      const remoteMeta = await this.getRemoteMetadata();
      if (!remoteMeta) {
        this.logger.warn('Failed to get remote metadata');
        return false;
      }

      // Compare ETag if available
      if (remoteMeta.etag && localMeta.etag) {
        const upToDate = remoteMeta.etag === localMeta.etag;
        this.logger.debug('ETag comparison', { 
          local: localMeta.etag, 
          remote: remoteMeta.etag, 
          upToDate, 
          duration: Date.now() - startTime 
        });
        return upToDate;
      }

      // Fallback to size comparison
      const upToDate = remoteMeta.size === localMeta.size;
      this.logger.debug('Size comparison', { 
        local: localMeta.size, 
        remote: remoteMeta.size, 
        upToDate, 
        duration: Date.now() - startTime 
      });
      return upToDate;
    } catch (error) {
      this.logger.warn('Error checking if dataset is up-to-date', { 
        error: (error as Error).message 
      });
      return false;
    }
  }

  /**
   * Fetch metadata from the remote URL using HEAD request
   */
  private async getRemoteMetadata(): Promise<Metadata | null> {
    const startTime = Date.now();

    try {
      const downloadUrl = await this.discoverDownloadURL();
      this.logger.debug('Fetching remote metadata', { url: downloadUrl });

      const response = await axios.head(downloadUrl, {
        timeout: 30000,
        validateStatus: (status: number) => status === 200,
      });

      const meta: Metadata = {
        etag: response.headers.etag,
        size: parseInt(response.headers['content-length'] || '0', 10),
        sha256: '', // Will be filled after download
        downloadedAt: new Date(),
      };

      this.logger.debug('Remote metadata fetched', { 
        etag: meta.etag, 
        size: meta.size, 
        duration: Date.now() - startTime 
      });
      return meta;
    } catch (error) {
      this.logger.error('Failed to get remote metadata', { 
        error: (error as Error).message 
      });
      return null;
    }
  }

  /**
   * Discover the actual download URL from HuggingFace API
   */
  private async discoverDownloadURL(): Promise<string> {
    // If the URL doesn't look like a HuggingFace dataset URL, use it directly
    if (!this.parquetUrl.includes('huggingface.co/datasets/')) {
      this.logger.info('Using non-HuggingFace URL directly', { url: this.parquetUrl });
      return this.parquetUrl;
    }

    // For OpenFoodFacts, use the same filename as configured to ensure consistency
    const baseUrl = 'https://huggingface.co/datasets/openfoodfacts/product-database/resolve/main';
    
    // Extract the filename from the configured URL
    const urlParts = this.parquetUrl.split('/');
    const configuredFilename = urlParts[urlParts.length - 1];
    
    // Use the configured filename to ensure consistency
    const downloadUrl = `${baseUrl}/${configuredFilename}`;
    
    this.logger.info('Using consistent download URL', {
      configuredUrl: this.parquetUrl,
      downloadUrl: downloadUrl,
      filename: configuredFilename
    });
    
    return downloadUrl;
  }

  /**
   * Download the dataset with file locking
   */
  private async downloadWithLock(): Promise<void> {
    const startTime = Date.now();
    this.logger.info('Attempting to acquire download lock', { lockPath: this.lockPath });

    // Check if IGNORE_LOCK is enabled and forcefully remove lock file if it exists
    if (this.config.ignoreLock) {
      if (await fs.pathExists(this.lockPath)) {
        this.logger.warn('IGNORE_LOCK enabled, forcefully removing existing lock file', { lockPath: this.lockPath });
        try {
          await fs.remove(this.lockPath);
        } catch (error) {
          this.logger.warn('Failed to remove lock file', { error: (error as Error).message });
        }
      }
    }

    // Try to acquire lock
    let lockAcquired = false;
    try {
      lockAcquired = await this.acquireLock();
    } catch (error) {
      if (this.config.ignoreLock) {
        this.logger.warn('IGNORE_LOCK enabled but still failed to acquire lock, proceeding anyway', { 
          error: (error as Error).message 
        });
        // Continue with download without lock
      } else {
        this.logger.info('Another instance is downloading, waiting', { lockPath: this.lockPath });
        return this.waitForDownload();
      }
    }

    if (lockAcquired) {
      try {
        this.logger.info('Lock acquired, starting download', { duration: Date.now() - startTime });

      // Ensure data directory exists
      await fs.ensureDir(path.dirname(this.parquetPath));

      // Download to temporary file
      const tmpDir = path.join(process.cwd(), 'tmp-data');
      await fs.ensureDir(tmpDir);
      const urlParts = this.parquetUrl.split('/');
      const configuredFilename = urlParts[urlParts.length - 1];
      const tmpPath = path.join(tmpDir, `${configuredFilename}.tmp`);
      
      await this.downloadFile(tmpPath);

      // Compute SHA256
      const sha = await this.computeSHA256(tmpPath);

      // Get file size
      const stat = await fs.stat(tmpPath);

      // Get remote metadata for ETag
      const remoteMeta = await this.getRemoteMetadata();
      const etag = remoteMeta?.etag;

      // Save metadata
      const meta: Metadata = {
        sha256: sha,
        downloadedAt: new Date(),
        etag: etag,
        size: stat.size,
      };

      await this.saveMetadata(meta);

      // Atomic file replacement
      if (await fs.pathExists(this.parquetPath)) {
        await fs.remove(this.parquetPath);
      }

      await fs.move(tmpPath, this.parquetPath);

      this.logger.info('Dataset downloaded successfully', { 
        size: stat.size, 
        sha256: sha.substring(0, 16) + '...', 
        duration: Date.now() - startTime 
      });
      } finally {
        await this.releaseLock();
      }
    } else {
      // If we couldn't acquire the lock but ignoreLock is enabled, proceed anyway
      if (this.config.ignoreLock) {
        this.logger.warn('Proceeding without lock due to IGNORE_LOCK setting');
        try {
          // Ensure data directory exists
          await fs.ensureDir(path.dirname(this.parquetPath));

          // Download to temporary file
          const tmpDir = path.join(process.cwd(), 'tmp-data');
          await fs.ensureDir(tmpDir);
          const urlParts = this.parquetUrl.split('/');
          const configuredFilename = urlParts[urlParts.length - 1];
          const tmpPath = path.join(tmpDir, `${configuredFilename}.tmp`);
          
          await this.downloadFile(tmpPath);

          // Compute SHA256
          const sha = await this.computeSHA256(tmpPath);

          // Get file size
          const stat = await fs.stat(tmpPath);

          // Get remote metadata for ETag
          const remoteMeta = await this.getRemoteMetadata();
          const etag = remoteMeta?.etag;

          // Save metadata
          const meta: Metadata = {
            sha256: sha,
            downloadedAt: new Date(),
            etag: etag,
            size: stat.size,
          };

          await this.saveMetadata(meta);

          // Atomic file replacement
          if (await fs.pathExists(this.parquetPath)) {
            await fs.remove(this.parquetPath);
          }

          await fs.move(tmpPath, this.parquetPath);

          this.logger.info('Dataset downloaded successfully without lock', {
            size: stat.size,
            sha256: sha.substring(0, 16) + '...',
            duration: Date.now() - startTime
          });
        } catch (error) {
          this.logger.error('Failed to download dataset without lock', {
            error: (error as Error).message
          });
          throw error;
        }
      }
    }
  }

  /**
   * Download the file from the remote URL
   */
  private async downloadFile(filePath: string): Promise<void> {
    const startTime = Date.now();

    const downloadUrl = await this.discoverDownloadURL();
    this.logger.info('Downloading dataset', { url: downloadUrl, path: filePath });

    const response = await axios.get(downloadUrl, {
      responseType: 'stream',
      timeout: 30 * 60 * 1000, // 30 minutes
    });

    const writer = fs.createWriteStream(filePath);
    (response.data as any).pipe(writer);

    return new Promise((resolve, reject) => {
      writer.on('finish', () => {
        this.logger.info('Download completed', { duration: Date.now() - startTime });
        resolve();
      });
      writer.on('error', reject);
    });
  }

  /**
   * Wait for another instance to complete the download
   */
  private async waitForDownload(): Promise<void> {
    const ticker = setInterval(async () => {
      if (await fs.pathExists(this.parquetPath)) {
        this.logger.info('Dataset now available after other instance completed');
        clearInterval(ticker);
        return;
      }
    }, 2000);

    // Timeout after 10 minutes
    setTimeout(() => {
      clearInterval(ticker);
      throw new Error('Timeout waiting for download by other instance');
    }, 10 * 60 * 1000);
  }

  /**
   * Load metadata from the metadata file
   */
  private async loadMetadata(): Promise<Metadata> {
    const data = await fs.readFile(this.metadataPath, 'utf8');
    const meta = JSON.parse(data);
    
    // Convert date string back to Date object
    meta.downloadedAt = new Date(meta.downloadedAt);
    
    return meta;
  }

  /**
   * Save metadata to the metadata file
   */
  private async saveMetadata(meta: Metadata): Promise<void> {
    const data = JSON.stringify(meta, null, 2);
    await fs.writeFile(this.metadataPath, data, 'utf8');
  }

  /**
   * Acquire an exclusive lock
   */
  private async acquireLock(): Promise<boolean> {
    // Ensure the directory exists for the lock file
    await fs.ensureDir(path.dirname(this.lockPath));

    try {
      // Try to create the lock file - this will fail if it already exists
      await fs.writeFile(this.lockPath, new Date().toISOString(), { flag: 'wx' });
      return true;
    } catch (error) {
      // If file exists, we couldn't acquire the lock
      if ((error as any).code === 'EEXIST') {
        return false;
      }
      throw error;
    }
  }

  /**
   * Release the lock file
   */
  private async releaseLock(): Promise<void> {
    try {
      await fs.remove(this.lockPath);
    } catch (error) {
      this.logger.warn('Failed to remove lock file', {
        error: (error as Error).message
      });
    }
  }

  /**
   * Compute the SHA256 hash of a file
   */
  private async computeSHA256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      
      stream.on('data', (data: string | Buffer) => {
        hash.update(data);
      });
      
      stream.on('end', () => {
        resolve(hash.digest('hex'));
      });
      
      stream.on('error', reject);
    });
  }

  /**
   * Generate metadata for an existing parquet file
   */
  private async generateMetadataForExistingFile(): Promise<Metadata> {
    // Get file stats
    const stat = await fs.stat(this.parquetPath);

    // Compute SHA256
    const sha = await this.computeSHA256(this.parquetPath);

    // Try to get remote metadata for ETag comparison
    const remoteMeta = await this.getRemoteMetadata();
    const etag = remoteMeta?.etag;

    return {
      sha256: sha,
      downloadedAt: stat.mtime, // Use file modification time as download time
      etag: etag,
      size: stat.size,
    };
  }
}

/**
 * Create a new dataset manager
 */
export function createDatasetManager(
  parquetUrl: string,
  parquetPath: string,
  metadataPath: string,
  lockPath: string,
  config: Config,
  logger: Logger
): DatasetManager {
  return new DatasetManager(
    parquetUrl,
    parquetPath,
    metadataPath,
    lockPath,
    config,
    logger
  );
}