export class WorkflowError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}
