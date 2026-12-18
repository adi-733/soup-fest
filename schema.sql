BEGIN;

CREATE TABLE event (
  id integer PRIMARY KEY CHECK (id = 1),
  version bigint NOT NULL DEFAULT 0,
  generation uuid NOT NULL DEFAULT gen_random_uuid(),
  submissions_open boolean NOT NULL DEFAULT true,
  voting_open boolean NOT NULL DEFAULT false,
  reveal_step integer NOT NULL DEFAULT -1 CHECK (reveal_step >= -1),
  countdown_until timestamptz,
  podium jsonb,
  results jsonb
);
INSERT INTO event (id) VALUES (1);

CREATE TABLE soups (
  number integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_key uuid UNIQUE NOT NULL,
  edit_hash text NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  soup_name text NOT NULL,
  cook_name text NOT NULL,
  photo_url text NOT NULL,
  thumbnail_url text NOT NULL,
  deleted boolean NOT NULL DEFAULT false
);

CREATE TABLE voting_codes (code text PRIMARY KEY);
CREATE TABLE ballot_receipts (
  request_id uuid PRIMARY KEY,
  request_hash text NOT NULL,
  voided boolean NOT NULL DEFAULT false
);
CREATE TABLE ballots (
  code text PRIMARY KEY REFERENCES voting_codes(code) ON DELETE CASCADE,
  request_id uuid UNIQUE NOT NULL REFERENCES ballot_receipts(request_id)
);
CREATE TABLE allocations (
  code text REFERENCES ballots(code) ON DELETE CASCADE,
  soup_number integer REFERENCES soups(number),
  spoons integer NOT NULL CHECK (spoons BETWEEN 1 AND 3),
  PRIMARY KEY (code, soup_number)
);
CREATE INDEX allocations_by_soup ON allocations(soup_number);

CREATE TABLE rate_limits (
  scope text NOT NULL,
  ip text NOT NULL,
  bucket bigint NOT NULL,
  attempts integer NOT NULL,
  PRIMARY KEY (scope, ip)
);
CREATE TABLE blob_cleanup (
  target text PRIMARY KEY,
  ready_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
