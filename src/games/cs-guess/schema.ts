import { z } from 'zod';

// Skeleton metadata schema; full roster schemas will be defined in the Game 1 milestone.
export const RosterMetaSchema = z.object({
  dataAsOf: z.string().min(1),
});

export type RosterMeta = z.infer<typeof RosterMetaSchema>;
