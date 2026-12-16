import { HttpError } from '../utils/http-error.js';

/** Zod validation at the HTTP boundary; handlers read only req.validated. */
export function validate(schemas = {}) {
  return (req, res, next) => {
    const validated = {};
    for (const source of ['params', 'query', 'body']) {
      const schema = schemas[source];
      if (!schema) {
        if (source === 'body') validated.body = req.body;
        continue;
      }
      const input = source === 'body' ? (req.body ?? {}) : (req[source] ?? {});
      const result = schema.safeParse(input);
      if (!result.success) {
        const details = result.error.issues.map((issue) => ({
          path: issue.path.join('.') || source,
          message: issue.message,
        }));
        return next(new HttpError(400, 'VALIDATION_ERROR', 'Please check the highlighted fields and try again.', details));
      }
      validated[source] = result.data;
    }
    req.validated = validated;
    return next();
  };
}
