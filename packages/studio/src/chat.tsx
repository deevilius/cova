import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

import { api, type ChatState } from './api';
import { useServerEvent, useStreamStart } from './events';

const ChatContext = createContext<{ chat: ChatState | undefined } | undefined>(undefined);

/** The open (or last) chat with an agent – live from `chat` events, shared by the AI screen and the header. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const [chat, setChat] = useState<ChatState>();
  useServerEvent<ChatState | null>('chat', (next) => setChat(next ?? undefined));
  useStreamStart(
    () =>
      void api.chat().then(
        ({ chat: loaded }) => setChat(loaded ?? undefined),
        () => {},
      ),
  );
  useEffect(() => {
    let open = true;
    api.chat().then(
      ({ chat: loaded }) => open && setChat((current) => current ?? loaded ?? undefined),
      () => {},
    );
    return () => {
      open = false;
    };
  }, []);
  return <ChatContext.Provider value={{ chat }}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatState | undefined {
  return useContext(ChatContext)?.chat;
}

/** Whether a chat is open – starting another waits until it ended. */
export function isOpen(chat: ChatState | undefined): boolean {
  return Boolean(chat && chat.status !== 'ended' && chat.status !== 'failed');
}
