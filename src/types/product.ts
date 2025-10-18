/**
 * Product types for OpenFoodFacts MCP Server
 * Ported from Go implementation to TypeScript
 */

export interface Nutriment {
  '100g'?: number;
  name?: string;
  prepared_100g?: number;
  prepared_serving?: number;
  prepared_unit?: string;
  prepared_value?: number;
  serving?: number;
  unit?: string;
  value?: number;
}

export interface Ingredient {
  ciqual_food_code?: string;
  ciqual_proxy_food_code?: string;
  ecobalyse_code?: string;
  ecobalyse_proxy_code?: string;
  from_palm_oil?: string;
  id: string;
  ingredients?: Record<string, any>[];
  is_in_taxonomy?: number;
  labels?: string;
  origins?: string;
  percent?: number;
  percent_estimate?: number;
  percent_max?: number;
  percent_min?: number;
  processing?: string;
  quantity?: string;
  quantity_g?: number;
  text: string;
  vegan?: string;
  vegetarian?: string;
}

export interface SimplifiedIngredient {
  id: string;
  text: string;
  percent_estimate?: number;
}

export interface Product {
  code: string;
  product_name: string;
  brands: string;
  nutriments: Record<string, any>;
  link: string;
  ingredients?: Record<string, any> | Ingredient[];
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
  serving_size?: string;
}

export interface SimplifiedProduct {
  code: string;
  product_name: string;
  brands: string;
  link: string;
  nutriments: Record<string, any>;
  ingredients: SimplifiedIngredient[];
}

export interface SearchProductsResponse {
  found: boolean;
  count: number;
  products: Product[];
}

export interface SearchBarcodeResponse {
  found: boolean;
  product?: Product;
}

export interface SearchProductsSimplifiedResponse {
  found: boolean;
  count: number;
  products: SimplifiedProduct[];
}

/**
 * Converts a full Product to a SimplifiedProduct
 * Ported from Go implementation
 */
export function toSimplified(product: Product): SimplifiedProduct {
  const processedNutriments = processNutrimentsForSimplified(product.nutriments);

  const simplified: SimplifiedProduct = {
    code: product.code,
    product_name: product.product_name,
    brands: product.brands,
    link: product.link,
    nutriments: processedNutriments,
    ingredients: [],
  };

  // Convert ingredients if they exist
  if (product.ingredients) {
    if (Array.isArray(product.ingredients)) {
      for (const ingredientData of product.ingredients) {
        if (typeof ingredientData === 'object' && ingredientData !== null) {
          const ingredient: SimplifiedIngredient = {
            id: ingredientData.id || '',
            text: ingredientData.text || '',
            percent_estimate: ingredientData.percent_estimate,
          };

          // Only add ingredient if it has required fields
          if (ingredient.id && ingredient.text) {
            simplified.ingredients.push(ingredient);
          }
        }
      }
    }
  }

  return simplified;
}

/**
 * Processes nutriments to redact energy (kJ) and normalize to energy-kcal
 * Ported from Go implementation
 */
function processNutrimentsForSimplified(nutriments: Record<string, any>): Record<string, any> {
  if (!nutriments) {
    return {};
  }

  // Create a copy to avoid modifying the original
  const processed: Record<string, any> = { ...nutriments };

  // Handle energy field redaction
  const hasKcal = 'energy-kcal' in processed;
  const energyKj = processed.energy;

  if (hasKcal) {
    // Keep energy-kcal, remove energy (kJ)
    delete processed.energy;
  } else if (energyKj) {
    // Convert energy (kJ) to energy-kcal and remove original energy
    if (typeof energyKj === 'object' && energyKj !== null) {
      // Create converted kcal data
      const kcalData: Record<string, any> = { ...energyKj };

      // Convert kJ values to kcal (divide by 4.184)
      if (typeof kcalData['100g'] === 'number') {
        kcalData['100g'] = kcalData['100g'] / 4.184;
      }
      if (typeof kcalData.serving === 'number') {
        kcalData.serving = kcalData.serving / 4.184;
      }
      if (typeof kcalData.value === 'number') {
        kcalData.value = kcalData.value / 4.184;
      }

      // Update name and unit
      kcalData.name = 'energy-kcal';
      kcalData.unit = 'kcal';

      processed['energy-kcal'] = kcalData;
    }
    // Remove original energy (kJ) field
    delete processed.energy;
  }

  return processed;
}