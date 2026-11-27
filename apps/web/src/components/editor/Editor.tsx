"use client";

import { useEffect, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { SlashCommand } from "./SlashCommand";

const REALTIME_URL =
  process.env.NEXT_PUBLIC_REALTIME_URL ?? "ws://localhost:1234";

type EditorProps = {
  documentId: string;
  editable: boolean;
  userId: string;
  userName: string;
};

type CollabState = {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  participants: Participant[];
};

type Participant = { clientId: number; name: string; color: string };

export default function Editor(props: EditorProps) {
  const [collab, setCollab] = useState<CollabState | null>(null);
  const [status, setStatus] = useState("connecting");
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let provider: HocuspocusProvider | undefined;
    const doc = new Y.Doc();
    const persistence = new IndexeddbPersistence(
      `workspace:${props.userId}:${props.documentId}`,
      doc,
    );

    async function connect() {
      try {
        await persistence.whenSynced;
        if (cancelled) return;

        const activeProvider = new HocuspocusProvider({
          url: REALTIME_URL,
          name: props.documentId,
          document: doc,
          token: async () => {
            try {
              const token = await getRealtimeToken(props.documentId);
              if (!cancelled) {
                setOffline(false);
                setError(null);
              }
              return token;
            } catch (cause) {
              if (!cancelled) {
                setOffline(cause instanceof OfflineConnectionError);
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not authorize the realtime connection.",
                );
              }
              throw cause;
            }
          },
          onStatus: ({ status: nextStatus }) => {
            setStatus(nextStatus);
            if (nextStatus === "connected") {
              setOffline(false);
              setError(null);
            }
          },
          onSynced: ({ state }) => {
            setSynced(state);
            if (state) {
              setOffline(false);
              setError(null);
            }
          },
          onAuthenticationFailed: () => {
            setStatus("error");
            setError((current) =>
              current ?? "The realtime server denied access to this document.",
            );
          },
        });
        provider = activeProvider;
        const getParticipants = (): Participant[] => {
          const states = activeProvider.awareness?.getStates();
          return Array.from(states?.entries() ?? []).flatMap(
            ([clientId, state]) => {
              const user = state.user;
              if (
                typeof user !== "object" ||
                user === null ||
                !("name" in user) ||
                typeof user.name !== "string"
              ) {
                return [];
              }
              return [{
                clientId,
                name: user.name,
                color: "color" in user && typeof user.color === "string"
                  ? user.color
                  : "#496d54",
              }];
            },
          );
        };
        const updateParticipants = () => {
          setCollab((current) => {
            if (!current || current.provider !== activeProvider) return current;
            return { ...current, participants: getParticipants() };
          });
        };
        activeProvider.awareness?.setLocalStateField("user", {
          name: props.userName,
          color: getUserColor(props.userId),
        });
        activeProvider.awareness?.on("change", updateParticipants);
        setCollab({ doc, provider: activeProvider, participants: getParticipants() });
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load this document's local copy.",
          );
          setStatus("error");
        }
      }
    }

    void connect();

    return () => {
      cancelled = true;
      provider?.destroy();
      void persistence.destroy();
      doc.destroy();
    };
  }, [props.documentId, props.userId, props.userName]);

  if (!collab) {
    return (
      <div>
        <ConnectionStatus status={status} synced={synced} error={error} offline={offline} />
        <div className="tiptap-editor" />
      </div>
    );
  }

  return (
    <div>
      <ConnectionStatus status={status} synced={synced} error={error} offline={offline} />
      <div className="presence-list" aria-label="People in this document">
        {collab.participants.map((participant) => (
          <span
            className="presence-avatar"
            key={participant.clientId}
            title={participant.name}
            style={{ backgroundColor: participant.color }}
          >
            {participant.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </div>
      <CollaborativeEditor
        editable={props.editable}
        doc={collab.doc}
        provider={collab.provider}
        userName={props.userName}
        userColor={getUserColor(props.userId)}
      />
    </div>
  );
}

function CollaborativeEditor({
  editable,
  doc,
  provider,
  userName,
  userColor,
}: Pick<EditorProps, "editable"> & {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  userName: string;
  userColor: string;
}) {
  const editor = useEditor({
    extensions: [
      // Yjs has its own undo manager, so turn off Tiptap's built-in history
      StarterKit.configure({ undoRedo: false }),
      Placeholder.configure({ placeholder: "Start writing... Type / for commands" }),
      Collaboration.configure({ document: doc }),
      CollaborationCaret.configure({
        provider,
        user: { name: userName, color: userColor },
      }),
      SlashCommand,
    ],
    editable,
    immediatelyRender: false, // avoids a hydration mismatch in Next.js
    editorProps: {
      attributes: { class: "tiptap-editor" },
    },
  });

  return <EditorContent editor={editor} />;
}

function ConnectionStatus({
  status,
  synced,
  error,
  offline,
}: {
  status: string;
  synced: boolean;
  error: string | null;
  offline: boolean;
}) {
  const label = offline
    ? "Offline editing"
    : error
    ? "Connection error"
    : status === "connected" && synced
      ? "All changes saved"
      : status === "connected"
        ? "Syncing..."
        : status === "connecting"
          ? "Connecting..."
          : "Disconnected";

  return (
    <p className={`connection-status${error ? " connection-error" : ""}`} role="status">
      {label}{error ? `: ${error}` : ""}
    </p>
  );
}

async function getRealtimeToken(documentId: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(
      `/api/realtime-token?documentId=${encodeURIComponent(documentId)}`,
      { cache: "no-store" },
    );
  } catch (cause) {
    throw new OfflineConnectionError(
      "Offline. Changes are saved on this device and will sync when reconnected.",
      { cause },
    );
  }

  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? "You no longer have access to this document."
        : "Could not authorize the realtime connection.",
    );
  }

  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("token" in body) ||
    typeof body.token !== "string"
  ) {
    throw new Error("The realtime authorization response was invalid.");
  }
  return body.token;
}

class OfflineConnectionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "OfflineConnectionError";
  }
}

function getUserColor(userId: string): string {
  const colors = ["#496d54", "#8a5a44", "#4b668d", "#8b5d8e", "#8a6c2f"];
  let hash = 0;
  for (const character of userId) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }
  return colors[((hash % colors.length) + colors.length) % colors.length];
}