import assert from "node:assert/strict";
import test from "node:test";
import { Database } from "@hocuspocus/extension-database";
import { Server } from "@hocuspocus/server";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

function createServer(fetch: () => Uint8Array | null, store: (state: Uint8Array) => void) {
  return new Server({
    port: 0,
    debounce: 20,
    maxDebounce: 100,
    quiet: true,
    extensions: [
      new Database({
        async fetch() {
          return fetch();
        },
        async store({ state }) {
          store(new Uint8Array(state));
        },
      }),
    ],
  });
}

function connectClient(url: string, documentName: string, document: Y.Doc) {
  let resolveSynced: () => void = () => {};
  let rejectSynced: (error: Error) => void = () => {};
  const synced = new Promise<void>((resolve, reject) => {
    resolveSynced = resolve;
    rejectSynced = reject;
  });
  const timeout = setTimeout(
    () => rejectSynced(new Error("Timed out waiting for Hocuspocus sync.")),
    5000,
  );
  const provider = new HocuspocusProvider({
    url,
    name: documentName,
    document,
    onSynced: ({ state }) => {
      if (state) {
        clearTimeout(timeout);
        resolveSynced();
      }
    },
  });
  return { provider, synced };
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for collaboration state.");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("two clients converge and the database extension restores their state", async () => {
  let storedState: Uint8Array | null = null;
  let server = createServer(() => storedState, (state) => {
    storedState = state;
  });
  const providers: HocuspocusProvider[] = [];
  const documents: Y.Doc[] = [];

  try {
    await server.listen();
    const url = `ws://127.0.0.1:${server.address.port}`;
    const documentName = "integration-document";
    const firstDocument = new Y.Doc();
    const secondDocument = new Y.Doc();
    documents.push(firstDocument, secondDocument);

    const firstClient = connectClient(url, documentName, firstDocument);
    const secondClient = connectClient(url, documentName, secondDocument);
    providers.push(firstClient.provider, secondClient.provider);
    await Promise.all([firstClient.synced, secondClient.synced]);

    firstDocument.getText("content").insert(0, "from first ");
    secondDocument.getText("content").insert(0, "from second ");
    await waitFor(() => {
      const firstText = firstDocument.getText("content").toString();
      return (
        firstText === secondDocument.getText("content").toString() &&
        firstText.includes("from first ") &&
        firstText.includes("from second ")
      );
    });

    await waitFor(() => storedState !== null);
    for (const provider of providers) provider.destroy();
    providers.length = 0;
    await server.destroy();
    server = createServer(() => storedState, () => {});

    await server.listen();
    const restoredDocument = new Y.Doc();
    documents.push(restoredDocument);
    const restoredClient = connectClient(
      `ws://127.0.0.1:${server.address.port}`,
      documentName,
      restoredDocument,
    );
    providers.push(restoredClient.provider);
    await restoredClient.synced;
    assert.equal(
      restoredDocument.getText("content").toString(),
      firstDocument.getText("content").toString(),
    );
  } finally {
    for (const provider of providers) provider.destroy();
    for (const document of documents) document.destroy();
    await server.destroy();
  }
});
