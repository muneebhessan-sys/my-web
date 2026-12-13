CREATE TABLE owner_app_state (
  owner_id INTEGER PRIMARY KEY REFERENCES owners(id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  state_json TEXT NOT NULL CHECK (json_valid(state_json)),
  updated_at TEXT NOT NULL
) STRICT;
