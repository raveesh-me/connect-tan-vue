<script setup lang="ts">
import { ref } from "vue";
import { wrapClientWithQuery } from "./rpc_query_wrappers";
import { elizaClient } from "./clients";
import { ElizaService } from "../gen/proto/connectrpc/eliza/eliza.v1_pb";

// State
const inputValue = ref("");
const messages = ref<{ fromMe: boolean; message: string }[]>([]);

// Wrap the client
const client = wrapClientWithQuery(elizaClient, ElizaService);

// Create mutation during setup (Vue Query hook called here, in setup)
const sayMutation = client.say.mutation({
  onSuccess: (response: any) => {
    // Add Eliza response
    messages.value.push({
      fromMe: false,
      message: response.sentence,
    });
  },
});

// Handlers
const handleSubmit = async (e: Event) => {
  e.preventDefault();

  const value = inputValue.value;
  if (!value.trim()) return;

  // Clear input
  inputValue.value = "";

  // Add user message
  messages.value.push({
    fromMe: true,
    message: value,
  });

  // Trigger the mutation (NOT calling useQuery here)
  sayMutation.mutate({ sentence: value });
};
</script>

<template>
  <div>
    <ol>
      <li v-for="(msg, index) in messages" :key="index">
        {{ msg.fromMe ? "ME:" : "ELIZA:" }} {{ msg.message }}
      </li>
    </ol>
    <form @submit="handleSubmit">
      <input v-model="inputValue" />
      <button type="submit">Send</button>
    </form>
  </div>
</template>

<style scoped>
/* You can adapt your App.css styles here */
</style>