export type Soup = {
  number: number;
  soupName: string;
  thumbnailUrl: string;
  photoUrl: string;
};
export type HostSoup = Soup & { cookName: string; revision: number };
export type ScoredSoup = Soup & { cookName: string; spoons: number };
export type Tier = { placing: number; soups: ScoredSoup[] };
export type Reveal = {
  phase: "idle" | "countdown" | "drumroll" | "revealed" | "finished";
  step: number;
  placing: number | null;
  countdownUntil: number | null;
  tiers: Tier[];
};
export type Version = {
  version: string;
  generation: string;
  serverTime: number;
  submissionsOpen: boolean;
  votingOpen: boolean;
};
export type CodeUsage = { code: string; used: boolean };
export type HostState = {
  soups: HostSoup[];
  turnout: { issued: number; used: number; remaining: number };
  submissionsOpen: boolean;
  votingOpen: boolean;
  version: string;
  reveal: Reveal;
  tallies: { number: number; spoons: number }[] | null;
  cleanupPending: number;
};
