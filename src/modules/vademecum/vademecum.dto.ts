import { z } from 'zod';

export const searchMedicationsSchema = z.object({
    q: z.string().optional(),
    action: z.string().optional(),
    drug: z.string().optional(),
    atc: z.string().optional(),
    gtin: z.string().optional(),
    snomed: z.string().optional(),
    monodroga: z.string().optional(),
    limit: z.coerce.number().min(1).max(100).default(20),
    skip: z.coerce.number().min(0).default(0),
});

export const searchCatalogSchema = z.object({
    q: z.string().optional(),
    limit: z.coerce.number().min(1).max(100).default(20),
    skip: z.coerce.number().min(0).default(0),
});

export type SearchMedicationsDTO = z.infer<typeof searchMedicationsSchema>;
export type SearchCatalogDTO = z.infer<typeof searchCatalogSchema>;
