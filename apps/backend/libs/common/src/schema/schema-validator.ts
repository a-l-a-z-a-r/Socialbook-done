import * as fs from 'fs';
import * as path from 'path';

type PrimitiveType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';

type SchemaProperty = {
  type?: PrimitiveType;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  const?: string | number | boolean;
  enum?: Array<string | number | boolean>;
  format?: 'date-time' | 'date';
  /** Arrays: the schema every item must meet, and the allowed length. */
  items?: SchemaProperty;
  minItems?: number;
  maxItems?: number;
  /** Nested objects. */
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, SchemaProperty>;
};

type ObjectSchema = {
  title?: string;
  type: 'object';
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, SchemaProperty>;
};

const schemaCache = new Map<string, ObjectSchema>();

// A service's own API schemas live in <service>/schemas (the working directory);
// the shared event contracts ship inside this package (dist/schema -> ../../schemas).
const schemaBaseCandidates = [
  path.resolve(process.cwd(), 'schemas'),
  path.resolve(__dirname, '../../schemas'),
];

const getSchemaPath = (schemaRelativePath: string) => {
  for (const basePath of schemaBaseCandidates) {
    const fullPath = path.join(basePath, schemaRelativePath);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }

  throw new Error(`Schema not found: ${schemaRelativePath}`);
};

const loadSchema = (schemaRelativePath: string): ObjectSchema => {
  if (schemaCache.has(schemaRelativePath)) {
    return schemaCache.get(schemaRelativePath)!;
  }

  const schemaPath = getSchemaPath(schemaRelativePath);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as ObjectSchema;
  schemaCache.set(schemaRelativePath, schema);
  return schema;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isDateTime = (value: string) => !Number.isNaN(Date.parse(value));
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isDateTime(value);

const validateProperty = (name: string, value: unknown, property: SchemaProperty): string | null => {
  if (property.const !== undefined && value !== property.const) {
    return `${name} must equal ${JSON.stringify(property.const)}`;
  }

  if (property.enum && !property.enum.includes(value as string | number | boolean)) {
    return `${name} must be one of ${property.enum.map((entry) => JSON.stringify(entry)).join(', ')}`;
  }

  if (property.type === 'string') {
    if (typeof value !== 'string') {
      return `${name} must be a string`;
    }
    if (property.minLength !== undefined && value.length < property.minLength) {
      return `${name} must be at least ${property.minLength} characters`;
    }
    if (property.format === 'date-time' && !isDateTime(value)) {
      return `${name} must be a valid date-time`;
    }
    if (property.format === 'date' && !isDate(value)) {
      return `${name} must be a valid date (YYYY-MM-DD)`;
    }
    return null;
  }

  if (property.type === 'number' || property.type === 'integer') {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      return `${name} must be a number`;
    }
    if (property.type === 'integer' && !Number.isInteger(value)) {
      return `${name} must be an integer`;
    }
    if (property.minimum !== undefined && value < property.minimum) {
      return `${name} must be >= ${property.minimum}`;
    }
    if (property.maximum !== undefined && value > property.maximum) {
      return `${name} must be <= ${property.maximum}`;
    }
    return null;
  }

  if (property.type === 'boolean' && typeof value !== 'boolean') {
    return `${name} must be a boolean`;
  }

  if (property.type === 'object') {
    if (!isObject(value)) return `${name} must be an object`;
    if (property.properties) {
      const result = validateObject(property as ObjectSchema, value);
      if (!result.valid) return `${name}: ${result.error}`;
    }
  }

  if (property.type === 'array') {
    if (!Array.isArray(value)) return `${name} must be an array`;
    if (property.minItems !== undefined && value.length < property.minItems) {
      return `${name} must have at least ${property.minItems} items`;
    }
    if (property.maxItems !== undefined && value.length > property.maxItems) {
      return `${name} must have at most ${property.maxItems} items`;
    }
    if (property.items) {
      for (let index = 0; index < value.length; index++) {
        const error = validateProperty(`${name}[${index}]`, value[index], property.items);
        if (error) return error;
      }
    }
  }

  return null;
};

const validateObject = (
  schema: ObjectSchema,
  payload: Record<string, unknown>,
): { valid: true } | { valid: false; error: string } => {
  const properties = schema.properties || {};
  for (const field of schema.required || []) {
    const value = payload[field];
    if (value === undefined || value === null) {
      return { valid: false, error: `${field} is required` };
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(payload)) {
      if (!properties[key]) {
        return { valid: false, error: `${key} is not allowed` };
      }
    }
  }
  for (const [key, property] of Object.entries(properties)) {
    const value = payload[key];
    if (value === undefined || value === null) continue;
    const error = validateProperty(key, value, property);
    if (error) return { valid: false, error };
  }
  return { valid: true };
};

export const validateAgainstSchema = (
  schemaRelativePath: string,
  payload: unknown,
): { valid: true } | { valid: false; error: string } => {
  const schema = loadSchema(schemaRelativePath);

  if (!isObject(payload)) {
    return { valid: false, error: `${schema.title || 'Payload'} must be a JSON object` };
  }

  return validateObject(schema, payload);
};
