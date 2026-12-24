export class WebAuthnError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = "WebAuthnError";
    this.code = code;
  }
}
