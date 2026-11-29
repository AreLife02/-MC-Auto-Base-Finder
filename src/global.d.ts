export {};

declare global {
  interface CharacterSettings {
    version: number;
    login: { autoLogin: boolean; loginCommand: string; autoRegister: boolean; registerCommand: string; transferMode: 'none' | 'command' | 'gui'; transferCommand: string; secondMenuTarget: string; commandDelayMs: number; slowLogin: boolean; extraAfkCommands: string[] };
    automation: { antiAfk: boolean; antiAfkIntervalSeconds: number; autoEat: boolean; autoClicker: boolean; autoCommands: boolean; aiChat: boolean; movementAntiAfk: boolean; movementAntiAfkIntervalSeconds: number; movementAntiAfkDurationMs: number };
    connection: { autoReconnect: boolean; autoRespawn: boolean; reconnectDelaySeconds: number; maxReconnectAttempts: number; lowPowerMode: boolean; customOptions: Record<string, string | number | boolean> };
    notifications: { offlineAfter60Seconds: boolean; lowHealth: boolean; lowHealthThreshold: number; privateMessage: boolean; nearbyPlayer: boolean; pauseOnVerification: boolean; stopWhenPlayerNearby: boolean };
    advanced: { group: string; notes: string };
  }
  interface AccountProfile {
    id: string;
    name: string;
    host: string;
    port: number;
    version: string;
    authType: 'microsoft' | 'offline';
    username?: string;
    rtpCommand?: string;
    discordWebhookConfigured?: boolean;
    status: 'offline' | 'connecting' | 'online' | 'recovering' | 'error';
    /** How far a connecting bot got: handshake, joined (chat works), login-required, or ready (in game). */
    phase?: 'connecting' | 'joined' | 'login-required' | 'ready';
    createdAt: string;
  }
  interface AppEvent {
    id: string;
    type: 'bot-status' | 'target-found' | 'region-alert' | 'rtp' | 'discovery-error' | 'exploration' | 'automation' | 'app-error';
    level: 'info' | 'success' | 'warning' | 'error';
    title: string;
    detail: string;
    accountId: string;
    at: string;
  }
  interface BotEvent {
    accountId: string;
    type: 'status' | 'chat' | 'auth-code' | 'rtp-status' | 'discovery-targets' | 'discovery-status' | 'exploration-status' | 'exploration-position' | 'bot-position';
    status?: AccountProfile['status'];
    phase?: AccountProfile['phase'];
    detail?: string;
    message?: string;
    direction?: 'incoming' | 'outgoing';
    userCode?: string;
    verificationUri?: string;
    expiresIn?: number;
    targets?: DiscoveryTarget[];
    total?: number;
    newCount?: number;
    discoveryStatus?: 'scanning' | 'stopped' | 'error';
    rtpStatus?: 'idle' | 'waiting' | 'running' | 'success' | 'error';
    explorationStatus?: 'moving' | 'recovering' | 'stopped';
    position?: { x: number; y: number; z: number };
    goal?: { x: number; y: number; z: number };
    visitedCells?: number;
    dimension?: string;
    route?: Array<{ x: number; y: number; z: number }>;
    origin?: { x: number; y: number; z: number };
    maxDistance?: number;
    at: string;
  }
  interface DiscoveryRegion {
    id: string;
    server: string;
    dimension: string;
    x: number;
    y: number;
    z: number;
    score: number;
    reasons: string[];
    level: 'low' | 'medium' | 'high' | 'very-high';
    confidence: 'weak' | 'possible' | 'elevated';
    counts: { spawner: number; shulker: number; container: number };
    targetCount: number;
    categories: number;
  }
  interface DiscoveryTarget {
    accountId: string;
    server: string;
    dimension: string;
    block: string;
    type: 'spawner' | 'container' | 'shulker';
    x: number;
    y: number;
    z: number;
    firstSeen: string;
    lastSeen: string;
  }
  interface ChatEntry {
    direction: 'incoming' | 'outgoing';
    message: string;
    at: string;
  }
  interface Window {
    mcFinder: {
      listAccounts: () => Promise<AccountProfile[]>;
      addAccount: (input: { name: string; host: string; port: number; version: string; authType?: 'microsoft' | 'offline'; username?: string }) => Promise<AccountProfile>;
      removeAccount: (id: string) => Promise<boolean>;
      updateAccount: (id: string, input: { name: string; host: string; port: number; version: string; authType?: 'microsoft' | 'offline'; username?: string }) => Promise<AccountProfile>;
      duplicateAccount: (id: string) => Promise<AccountProfile>;
      getProfileSettings: (id: string) => Promise<CharacterSettings>;
      setProfileSettings: (id: string, settings: CharacterSettings) => Promise<CharacterSettings>;
      setProfileServerPassword: (id: string, password: string) => Promise<{ configured: boolean }>;
      getProfileSecretStatus: (id: string) => Promise<{ configured: boolean; encryptionAvailable: boolean }>;
      setRtpCommand: (id: string, command: string) => Promise<AccountProfile>;
      setDiscordWebhook: (id: string, webhook: string) => Promise<{ accountId: string; configured: boolean }>;
      startRtpDiscovery: (id: string) => Promise<{ started: boolean; position: { x: number; y: number; z: number }; dimension: string }>;
      cancelRtp: (id: string) => Promise<boolean>;
      getRtpState: (id: string) => Promise<{ active: boolean; status: 'idle' | 'waiting' | 'running' }>;
      startBot: (id: string) => Promise<{ started: boolean; alreadyRunning: boolean }>;
      stopBot: (id: string) => Promise<boolean>;
      sendChat: (id: string, message: string) => Promise<boolean>;
      getChatHistory: (id: string) => Promise<ChatEntry[]>;
      getTargets: () => Promise<DiscoveryTarget[]>;
      getRegions: () => Promise<DiscoveryRegion[]>;
      getEvents: (filters?: { accountId?: string; level?: string; limit?: number }) => Promise<AppEvent[]>;
      onAppEvent: (callback: (event: AppEvent) => void) => () => void;
      startExploration: (id: string, options?: { radius?: number; maxDistance?: number }) => Promise<{ started: boolean; alreadyRunning: boolean }>;
      stopExploration: (id: string) => Promise<boolean>;
      getExplorationState: (id: string) => Promise<{ explorationStatus: 'moving' | 'stopped'; detail: string; position: { x: number; y: number; z: number } | null; goal: { x: number; y: number; z: number } | null; visitedCells: number; route: Array<{ x: number; y: number; z: number }>; dimension: string | null }>;
      searchTargets: (filters?: { query?: string; type?: string; server?: string; dimension?: string; offset?: number; limit?: number }) => Promise<{ total: number; targets: DiscoveryTarget[] }>;
      startDiscovery: (id: string) => Promise<{ started: boolean; alreadyRunning: boolean }>;
      stopDiscovery: (id: string) => Promise<boolean>;
      openMicrosoftLink: () => Promise<void>;
      copyText: (value: string) => Promise<boolean>;
      onBotEvent: (callback: (event: BotEvent) => void) => () => void;
      getAppInfo: () => Promise<{ version: string; platform: string; packaged: boolean; tokenProtection: 'unknown' | 'encrypted' | 'memory-only' | 'plaintext-fallback' | 'disabled' }>;
    };
  }
}
