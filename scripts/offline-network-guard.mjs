import net from "node:net";
import dgram from "node:dgram";
// Test preload only. Explicit test mocks may replace fetch; an accidental
// unmocked fetch is always rejected without opening a connection.
globalThis.fetch = async () => { throw new Error("OFFLINE_TEST_NETWORK_BLOCKED"); };

// Also block raw TCP/UDP egress, including a library bypassing fetch.
net.Socket.prototype.connect = function () { throw new Error("OFFLINE_TEST_NETWORK_BLOCKED"); };
dgram.Socket.prototype.send = function () { throw new Error("OFFLINE_TEST_NETWORK_BLOCKED"); };
dgram.Socket.prototype.connect = function () { throw new Error("OFFLINE_TEST_NETWORK_BLOCKED"); };
