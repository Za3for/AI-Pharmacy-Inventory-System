-- Migration 013: Server-Side JWT Revocation (`token_version` on `users`)
-- Incrementing `token_version` on logout, password change/reset, role change, or account deactivation
-- immediately invalidates all previously issued JWTs for that user.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 1;
