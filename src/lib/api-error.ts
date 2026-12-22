export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: Record<string, string>) =>
  new ApiError(400, message, details);
export const unauthorized = (message = "Please log in to continue") => new ApiError(401, message);
export const forbidden = (message = "Your account cannot do this") => new ApiError(403, message);
export const notFound = (what: string) => new ApiError(404, `${what} was not found`);
export const conflict = (message: string) => new ApiError(409, message);
