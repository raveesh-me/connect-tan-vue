
import type { Client } from "@connectrpc/connect";

// useRpc.ts
import {
    useQuery,
    useMutation,
    useInfiniteQuery,
} from "@tanstack/vue-query";

import type {
    UseQueryOptions,
    UseMutationOptions,
    UseInfiniteQueryOptions,
} from "@tanstack/vue-query";


export function wrapClientWithQuery<T extends Client<any>>(
    client: T,
    service: any // the generated GenService (e.g. ElizaService)
) {
    return new Proxy({} as any, {
        get(_target, prop: string) {
            const method = client[prop as keyof T] as any;
            if (typeof method !== "function") return method;

            // Look up methodKind from the service definition
            const def = service.methods[prop];
            const kind = def?.methodKind ?? "unary";

            switch (kind) {
                case "unary":
                    // Return an object with both query and mutation builders
                    return {
                        // For read operations: call during setup
                        query: (params: any, options?: UseQueryOptions<any>) => 
                            useQuery({
                                queryKey: [prop, params],
                                queryFn: () => method(params),
                                ...options,
                            }),
                        
                        // For write operations: call during setup, then use .mutate()
                        mutation: (options?: UseMutationOptions<any, any, any>) =>
                            useMutation({
                                mutationFn: (params: any) => method(params),
                                ...options,
                            }),
                    };

                case "server_streaming":
                    // Return infinite query builder
                    return {
                        infiniteQuery: (params: any, options?: Omit<UseInfiniteQueryOptions<any>, 'queryKey' | 'queryFn'>) =>
                            useInfiniteQuery({
                                ...options,
                                queryKey: [prop, params] as any,
                                queryFn: async ({ pageParam }: { pageParam: unknown }) => {
                                    const stream = await method({ ...params, pageParam }) as AsyncIterable<any>;
                                    const results: any[] = [];
                                    for await (const item of stream) {
                                        results.push(item);
                                    }
                                    return results;
                                },
                            } as any),
                    };

                case "bidi_streaming":
                    // Return raw method for bidirectional streaming
                    return method;

                default:
                    // Return query/mutation builders for unknown types
                    return {
                        query: (params: any, options?: UseQueryOptions<any>) => 
                            useQuery({
                                queryKey: [prop, params],
                                queryFn: () => method(params),
                                ...options,
                            }),
                        mutation: (options?: UseMutationOptions<any, any, any>) =>
                            useMutation({
                                mutationFn: (params: any) => method(params),
                                ...options,
                            }),
                    };
            }
        },
    }) as any;
}