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
  interface Window {
    mcFinder: {
      listAccounts: () => Promise<AccountProfile[]>;
      addAccount: (input: { name: string; host: string; port: number; version: string }) => Promise<AccountProfile>;
      removeAccount: (id: string) => Promise<boolean>;
      getAppInfo: () => Promise<{ version: string; platform: string; packaged: boolean }>;
    };
  }
}
