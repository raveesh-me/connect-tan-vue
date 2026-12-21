import type {
  DescMessage,
  DescMethodServerStreaming,
  DescMethodUnary,
  DescService,
  MessageInitShape,
  MessageShape,
} from "@bufbuild/protobuf";
import {
  createClient,
  type CallOptions,
  type Client,
  type ConnectError,
  type Transport,
} from "@connectrpc/connect";
import {
  useMutation,
  useQuery,
  type UseMutationOptions,
  type UseMutationReturnType,
  type UseQueryOptions,
  type UseQueryReturnType,
} from "@tanstack/vue-query";
import type { Ref } from "vue";

/** The key a call is cached under. The service's full name keeps two services' methods of one name apart. */
export type RpcQueryKey = readonly [service: string, method: string, params: unknown];

/**
 * TanStack's options without the ref they may come in: Omit on a union with
 * Ref keeps only the keys both have, which is none of the options.
 */
type Plain<Options> = Options extends Ref ? never : Options extends (...args: never[]) => unknown ? never : Options;

/** useQuery's options, but for the key and the function, which the client sets. */
export type RpcQueryOptions<Data> = Omit<
  Plain<UseQueryOptions<Data, ConnectError, Data, Data, RpcQueryKey>>,
  "queryKey" | "queryFn"
>;

/** useMutation's options, but for the function, which the client sets. */
export type RpcMutationOptions<Data, Variables> = Omit<
  Plain<UseMutationOptions<Data, ConnectError, Variables>>,
  "mutationFn"
>;

/** What a unary method has beside the call itself. */
export interface UnaryHooks<I extends DescMessage, O extends DescMessage> {
  useQuery(
    params: MessageInitShape<I>,
    options?: RpcQueryOptions<MessageShape<O>>,
  ): UseQueryReturnType<MessageShape<O>, ConnectError>;
  useMutation(
    options?: RpcMutationOptions<MessageShape<O>, MessageInitShape<I>>,
  ): UseMutationReturnType<MessageShape<O>, ConnectError, MessageInitShape<I>, unknown>;
}

/** What a server-streaming method has beside the call: the whole stream, read to its end, as one list. */
export interface ServerStreamHooks<I extends DescMessage, O extends DescMessage> {
  useQuery(
    params: MessageInitShape<I>,
    options?: RpcQueryOptions<MessageShape<O>[]>,
  ): UseQueryReturnType<MessageShape<O>[], ConnectError>;
}

/** A Connect client whose unary and server-streaming methods carry their hooks. */
export type ClientWithQuery<S extends DescService> = {
  [K in keyof Client<S>]: Client<S>[K] &
    (S["method"][K] extends DescMethodUnary<infer I, infer O>
      ? UnaryHooks<I, O>
      : S["method"][K] extends DescMethodServerStreaming<infer I, infer O>
        ? ServerStreamHooks<I, O>
        : unknown);
};

type Call = (params: unknown, options?: CallOptions) => unknown;

/**
 * Returns the Connect client of service, with TanStack Query hooks on its
 * methods: useQuery and useMutation on a unary method, useQuery on a
 * server-streaming one, none on client- and bidi-streaming ones.
 */
export function createClientWithQuery<S extends DescService>(
  service: S,
  transport: Transport,
): ClientWithQuery<S> {
  const client = createClient(service, transport) as Record<string, Call>;
  const out: Record<string, unknown> = {};
  for (const method of service.methods) {
    // The client names a method by its localName (say), not its proto name (Say).
    const call = client[method.localName];
    if (!call) continue;
    const queryKey = (params: unknown): RpcQueryKey => [service.typeName, method.name, params];
    out[method.localName] = Object.assign(
      (params: unknown, options?: CallOptions) => call(params, options),
      hooksFor(method.methodKind, call, queryKey),
    );
  }
  return out as ClientWithQuery<S>;
}

function hooksFor(
  kind: DescService["methods"][number]["methodKind"],
  call: Call,
  queryKey: (params: unknown) => RpcQueryKey,
): object {
  switch (kind) {
    case "unary":
      return {
        useQuery: (params: unknown, options?: object) =>
          useQuery({
            ...options,
            queryKey: queryKey(params),
            queryFn: ({ signal }) => call(params, { signal }),
          }),
        useMutation: (options?: object) =>
          useMutation({
            ...options,
            mutationFn: async (params: unknown) => call(params),
          }),
      };
    case "server_streaming":
      return {
        useQuery: (params: unknown, options?: object) =>
          useQuery({
            ...options,
            queryKey: queryKey(params),
            queryFn: async ({ signal }) => {
              const items: unknown[] = [];
              for await (const item of call(params, { signal }) as AsyncIterable<unknown>) {
                items.push(item);
              }
              return items;
            },
          }),
      };
    default:
      return {};
  }
}
