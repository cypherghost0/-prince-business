export class ApiError extends Error {
    constructor(message: string, public status: number) {
        super(message);
    }
}

export function fail(message: string, status: number): never {
    throw new ApiError(message, status);
}
