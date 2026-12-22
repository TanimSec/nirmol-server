/** Sends `id` in place of Mongo's `_id`, in the document and everything nested in it. */
export const jsonOptions = {
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (_doc: unknown, json: Record<string, unknown>) => {
      delete json._id;
      return json;
    },
  },
} as const;
