import { z } from 'zod';
import {
  CUSTOM_BASES,
  CUSTOM_ICON_NAMES,
  CUSTOM_COLORS,
  CUSTOM_NAME_MAX,
  type CategoryType,
} from './categories';

/**
 * Payloads for /api/custom-categories. Pure, so it's unit-tested directly;
 * the routes check names against the user's list (customNameProblem) and the
 * limit against the database.
 */
const base = z.enum(CUSTOM_BASES as [CategoryType, ...CategoryType[]]);
const color = z.string().regex(/^#[0-9a-f]{6}$/i).default(CUSTOM_COLORS[0]!);
const icon = z.enum(CUSTOM_ICON_NAMES).nullable();
const description = z
  .string()
  .trim()
  .max(120)
  .transform((d) => (d.length === 0 ? null : d))
  .nullable();

export const createCustomCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(CUSTOM_NAME_MAX),
    base,
    color,
    description: description.optional().default(null),
    icon: icon.optional().default(null),
  })
  .strict();

export const updateCustomCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(CUSTOM_NAME_MAX).optional(),
    base: base.optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    description: description.optional(),
    icon: icon.optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Nothing to change.',
  });
