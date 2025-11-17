
import { createClient } from "@connectrpc/connect";
import type { Transport } from "@connectrpc/connect";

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

type AnyFn = (...args: any[]) => any;

type ServiceMethodDescriptor = {
    name?: string;
    methodKind?: string;
};

type ServiceDefinition = {
    methods: Record<string, ServiceMethodDescriptor> | ServiceMethodDescriptor[];
};

export function createClientWithQuery<TService extends ServiceDefinition>(
    service: TService,
    transport: Transport
) {
    const client = createClient(service as any, transport);
    const cache = new Map<PropertyKey, AnyFn>();
    const methodMap = normalizeMethods(service.methods);

    return new Proxy(client, {
        get(target, prop, receiver) {
            // Preserve existing properties (transport, etc.)
            if (cache.has(prop)) {
                return cache.get(prop as PropertyKey);
            }

            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== "function") {
                return value;
            }

            const method = value.bind(target) as AnyFn;
            const def = methodMap[prop as string];
            const kind = def?.methodKind ?? "unary";

            const enhanced = enhanceMethodWithQueries(prop as string, method, kind);
            cache.set(prop as PropertyKey, enhanced);
            return enhanced;
        },
    }) as typeof client;
}

function normalizeMethods(
    methods: ServiceDefinition["methods"]
): Record<string, ServiceMethodDescriptor> {
    if (Array.isArray(methods)) {
        return methods.reduce<Record<string, ServiceMethodDescriptor>>(
            (acc, method) => {
                if (method?.name) {
                    acc[method.name] = method;
                }
                return acc;
            },
            {}
        );
    }
    return methods ?? {};
}

function enhanceMethodWithQueries(
    methodName: string,
    method: AnyFn,
    kind: string
) {
    switch (kind) {
        case "server_streaming": {
            const callable = method as AnyFn;
            (callable as any).useInfiniteQuery = (
                params: any,
                options?: Omit<UseInfiniteQueryOptions<any>, "queryKey" | "queryFn">
            ) =>
                useInfiniteQuery({
                    ...options,
                    queryKey: [methodName, params] as any,
                    queryFn: async ({ pageParam }: { pageParam: unknown }) => {
                        const stream = (await method({
                            ...params,
                            pageParam,
                        })) as AsyncIterable<any>;
                        const results: any[] = [];
                        for await (const item of stream) {
                            results.push(item);
                        }
                        return results;
                    },
                } as any);
            return callable;
        }
        case "bidi_streaming": {
            // Bidirectional streaming is returned as-is.
            return method;
        }
        case "unary":
        default: {
            const callable = method as AnyFn;
            (callable as any).useQuery = (
                params: any,
                options?: UseQueryOptions<any>
            ) =>
                useQuery({
                    queryKey: [methodName, params],
                    queryFn: () => method(params),
                    ...options,
                });
            (callable as any).useMutation = (
                options?: UseMutationOptions<any, any, any>
            ) =>
                useMutation({
                    mutationFn: (params: any) => method(params),
                    ...options,
                });
            return callable;
        }
    }
}