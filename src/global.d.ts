export {};

declare global {
  interface AccountProfile {
    id: string;
    name: string;
    host: string;
    port: number;
    version: string;
    status: 'offline' | 'connecting' | 'online' | 'error';
    createdAt: string;
  }
  interface BotEvent {
    accountId: string;
    type: 'status' | 'chat' | 'auth-code';
    status?: AccountProfile['status'];
    detail?: string;
    message?: string;
    direction?: 'incoming' | 'outgoing';
    userCode?: string;
    verificationUri?: string;
    expiresIn?: number;
    at: string;
  }
  interface ChatEntry {
    direction: 'incoming' | 'outgoing';
    message: string;
    at: string;
  }
  interface Window {
    mcFinder: {
      listAccounts: () => Promise<AccountProfile[]>;
      addAccount: (input: { name: string; host: string; port: number; version: string }) => Promise<AccountProfile>;
      removeAccount: (id: string) => Promise<boolean>;
      startBot: (id: string) => Promise<{ started: boolean; alreadyRunning: boolean }>;
      stopBot: (id: string) => Promise<boolean>;
      sendChat: (id: string, message: string) => Promise<boolean>;
      getChatHistory: (id: string) => Promise<ChatEntry[]>;
      openMicrosoftLink: () => Promise<void>;
      copyText: (value: string) => Promise<boolean>;
      onBotEvent: (callback: (event: BotEvent) => void) => () => void;
      getAppInfo: () => Promise<{ version: string; platform: string; packaged: boolean }>;
    };
  }
}
