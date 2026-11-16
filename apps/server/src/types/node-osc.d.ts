declare module "node-osc" {
  export class Client {
    constructor(host: string, port: number);
    send(address: string, ...args: Array<number | string | boolean>): void;
    close(): void;
  }
  export class Server {
    constructor(port: number, host?: string);
    on(event: "message", cb: (msg: [string, ...unknown[]]) => void): void;
    close(): void;
  }
}
