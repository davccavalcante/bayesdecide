// The node-free core for edge runtimes and the browser. Re-exports the whole
// public surface, including the audit trail, except the Node-only file store,
// which lives at "@takk/bayesdecide/node". Everything here runs in Node, edge
// runtimes, and the browser, because the audit seal uses the Web Crypto API.

export * from "../audit/index.js";
export * from "../index.js";
