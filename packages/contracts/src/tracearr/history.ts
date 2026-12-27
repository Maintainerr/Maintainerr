import z from 'zod'

export const tracearrHistoryItemSchema = z.object({
  id: z.uuid(),
  server_id: z.uuid(),
  server_type: z.string().min(1),
  media_type: z.string().min(1),
  rating_key: z.string().min(1).nullable(),
  parent_rating_key: z.string().min(1).nullable(),
  grandparent_rating_key: z.string().min(1).nullable(),
  season_number: z.number().int().nullable(),
  episode_number: z.number().int().nullable(),
  percent_complete: z.number().nullable(),
  // Milliseconds played, summed across the play's segments.
  duration_ms: z.number().nullable().optional(),
  watched: z.boolean(),
  media_title: z.string().nullish(),
  // As recorded with the play: null when it ran before Tracearr knew them.
  imdb_id: z.string().nullish(),
  tmdb_id: z.number().int().nullish(),
  tvdb_id: z.number().int().nullish(),
  started_at: z.iso.datetime(),
  stopped_at: z.iso.datetime().nullable(),
  user: z.object({
    id: z.uuid(),
  }),
})

export type TracearrHistoryItem = z.infer<typeof tracearrHistoryItemSchema>

export const tracearrHistoryPageSchema = z.object({
  data: z.array(tracearrHistoryItemSchema),
  meta: z.object({
    nextCursor: z.string().nullable(),
    pageSize: z.number().int(),
  }),
})

export type TracearrHistoryPage = z.infer<typeof tracearrHistoryPageSchema>
