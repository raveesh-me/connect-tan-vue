// Run with npm test: Node runs the TypeScript itself (22.18 or later).
import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { createRouterTransport } from "@connectrpc/connect";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { createApp, effectScope } from "vue";

import {
  ElizaService,
  IntroduceResponseSchema,
  SayResponseSchema,
} from "../gen/proto/connectrpc/eliza/eliza.v1_pb.ts";
import { createClientWithQuery } from "./createClientWithQuery.ts";

/** A transport to an Eliza that answers with its name. */
function transportOf(name: string) {
  return createRouterTransport(({ service }) => {
    service(ElizaService, {
      say: (req) => create(SayResponseSchema, { sentence: `${name}: ${req.sentence}` }),
      async *introduce(req) {
        yield create(IntroduceResponseSchema, { sentence: `hi ${req.name}` });
        yield create(IntroduceResponseSchema, { sentence: `I am ${name}` });
      },
    });
  });
}

/** Runs body as a component's setup would, with a cache of its own. */
async function withQueries(body: (queryClient: QueryClient) => Promise<void>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const app = createApp({ render: () => null }).use(VueQueryPlugin, { queryClient });
  const scope = effectScope();
  try {
    await app.runWithContext(() => scope.run(() => body(queryClient)));
  } finally {
    scope.stop();
    queryClient.clear();
  }
}

test("same-named methods of two services never share a cache entry", async () => {
  // Eliza under another full name: its methods have the same names.
  const other = { ...ElizaService, typeName: "test.v1.OtherService" } as typeof ElizaService;
  const first = createClientWithQuery(ElizaService, transportOf("eliza"));
  const second = createClientWithQuery(other, {
    ...transportOf("other"),
    unary: (_method, ...rest) => transportOf("other").unary(ElizaService.method.say, ...(rest as [never, never, never, never])) as never,
  });
  await withQueries(async (queryClient) => {
    const a = first.say.useQuery({ sentence: "hello" });
    const b = second.say.useQuery({ sentence: "hello" });
    await Promise.all([a.suspense(), b.suspense()]);
    assert.equal(a.data.value?.sentence, "eliza: hello");
    assert.equal(b.data.value?.sentence, "other: hello");
    assert.deepEqual(
      queryClient.getQueryCache().getAll().map((q) => q.queryKey),
      [
        [ElizaService.typeName, "Say", { sentence: "hello" }],
        ["test.v1.OtherService", "Say", { sentence: "hello" }],
      ],
    );
  });
});

test("a server-streaming method is not treated as unary: its query is every message of the stream", async () => {
  const client = createClientWithQuery(ElizaService, transportOf("eliza"));
  assert.equal("useMutation" in client.introduce, false);
  await withQueries(async () => {
    const intro = client.introduce.useQuery({ name: "Ada" });
    await intro.suspense();
    assert.deepEqual(intro.data.value?.map((m) => m.sentence), ["hi Ada", "I am eliza"]);
  });
});

test("a bidi-streaming method has no hooks", () => {
  const client = createClientWithQuery(ElizaService, transportOf("eliza"));
  assert.equal(typeof client.converse, "function");
  assert.equal("useQuery" in client.converse, false);
  assert.equal("useMutation" in client.converse, false);
});

test("the plain call and useMutation still work, typed without a cast", async () => {
  const client = createClientWithQuery(ElizaService, transportOf("eliza"));
  const res = await client.say({ sentence: "plain" });
  assert.equal(res.sentence, "eliza: plain");
  await withQueries(async () => {
    const say = client.say.useMutation();
    const answer = await say.mutateAsync({ sentence: "written" });
    assert.equal(answer.sentence, "eliza: written");
  });
});

// Checked by npm test's tsc, never run: what the types refuse.
export function typesRefuse(client: ReturnType<typeof createClientWithQuery<typeof ElizaService>>) {
  // @ts-expect-error a request field that doesn't exist
  client.say.useQuery({ sentense: "typo" });
  // @ts-expect-error a stream is a read
  client.introduce.useMutation();
  // @ts-expect-error a bidi stream has no hooks
  client.converse.useQuery({});
  // @ts-expect-error the client sets the key
  client.say.useQuery({ sentence: "x" }, { queryKey: ["mine"] });
}

