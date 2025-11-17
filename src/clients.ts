import { ElizaService } from '../gen/proto/connectrpc/eliza/eliza.v1_pb';
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
export * from './rpc_query_wrappers';

// The transport defines what type of endpoint we're hitting.
// In our example we'll be communicating with a Connect endpoint.
// If your endpoint only supports gRPC-web, make sure to use
// `createGrpcWebTransport` instead.
const transport = createConnectTransport({
    baseUrl: "https://demo.connectrpc.com",
});
  
  
// Here we make the client itself, combining the service
// definition with the transport.
export const elizaClient = createClient(ElizaService, transport);
/// this is where we can export all module clients from??