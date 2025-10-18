import { Product, SimplifiedProduct, toSimplified } from '../src/types/product';

describe('Product Types', () => {
  describe('toSimplified', () => {
    it('should convert a full product to simplified product', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {
          'energy-kcal': {
            '100g': 100,
            name: 'energy-kcal',
            unit: 'kcal',
          },
          'proteins': {
            '100g': 10,
            name: 'proteins',
            unit: 'g',
          },
        },
        link: 'https://example.com/product/123456789',
        ingredients: [
          {
            id: 'ing1',
            text: 'Ingredient 1',
            percent_estimate: 50,
          },
          {
            id: 'ing2',
            text: 'Ingredient 2',
            percent_estimate: 30,
          },
        ],
        serving_quantity: 100,
        serving_quantity_unit: 'g',
        serving_size: '100g',
      };

      const simplified = toSimplified(product);

      expect(simplified).toEqual({
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        link: 'https://example.com/product/123456789',
        nutriments: {
          'energy-kcal': {
            '100g': 100,
            name: 'energy-kcal',
            unit: 'kcal',
          },
          'proteins': {
            '100g': 10,
            name: 'proteins',
            unit: 'g',
          },
        },
        ingredients: [
          {
            id: 'ing1',
            text: 'Ingredient 1',
            percent_estimate: 50,
          },
          {
            id: 'ing2',
            text: 'Ingredient 2',
            percent_estimate: 30,
          },
        ],
      });
    });

    it('should handle products without ingredients', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {},
        link: 'https://example.com/product/123456789',
      };

      const simplified = toSimplified(product);

      expect(simplified.ingredients).toEqual([]);
    });

    it('should handle products with string ingredients', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {},
        link: 'https://example.com/product/123456789',
        ingredients: 'Ingredient 1, Ingredient 2' as any,
      };

      const simplified = toSimplified(product);

      expect(simplified.ingredients).toEqual([]);
    });

    it('should convert energy from kJ to kcal when needed', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {
          'energy': {
            '100g': 418.4, // 100 kcal in kJ
            name: 'energy',
            unit: 'kJ',
          },
        },
        link: 'https://example.com/product/123456789',
      };

      const simplified = toSimplified(product);

      expect(simplified.nutriments).toEqual({
        'energy-kcal': {
          '100g': 100, // Converted to kcal
          name: 'energy-kcal',
          unit: 'kcal',
        },
      });
      
      // Original energy should be removed
      expect(simplified.nutriments['energy']).toBeUndefined();
    });

    it('should keep energy-kcal when it already exists', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {
          'energy': {
            '100g': 418.4,
            name: 'energy',
            unit: 'kJ',
          },
          'energy-kcal': {
            '100g': 95,
            name: 'energy-kcal',
            unit: 'kcal',
          },
        },
        link: 'https://example.com/product/123456789',
      };

      const simplified = toSimplified(product);

      expect(simplified.nutriments).toEqual({
        'energy-kcal': {
          '100g': 95, // Original value preserved
          name: 'energy-kcal',
          unit: 'kcal',
        },
      });
      
      // Original energy should be removed
      expect(simplified.nutriments['energy']).toBeUndefined();
    });

    it('should filter out ingredients without required fields', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: {},
        link: 'https://example.com/product/123456789',
        ingredients: [
          {
            id: 'ing1',
            text: 'Ingredient 1',
            percent_estimate: 50,
          },
          {
            text: 'Ingredient 2', // Missing id
            percent_estimate: 30,
          },
          {
            id: 'ing3', // Missing text
            percent_estimate: 20,
          },
          {
            id: '',
            text: '', // Empty id and text
            percent_estimate: 10,
          },
          {
            id: 'ing4',
            text: 'Ingredient 4',
            percent_estimate: 40,
          },
        ],
      };

      const simplified = toSimplified(product);

      expect(simplified.ingredients).toEqual([
        {
          id: 'ing1',
          text: 'Ingredient 1',
          percent_estimate: 50,
        },
        {
          id: 'ing4',
          text: 'Ingredient 4',
          percent_estimate: 40,
        },
      ]);
    });

    it('should handle products with null nutriments', () => {
      const product: Product = {
        code: '123456789',
        product_name: 'Test Product',
        brands: 'Test Brand',
        nutriments: null as any,
        link: 'https://example.com/product/123456789',
      };

      const simplified = toSimplified(product);

      expect(simplified.nutriments).toEqual({});
    });
  });
});