// Input validation at the API boundary. Everything from the client is untrusted.

import { ValidationError } from './errors.js';

export const LIMITS = { groupName: 80, memberName: 40, description: 120, maxMembers: 50 };

export function requireText(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`${field} is required`);
  }
  const text = value.trim();
  if (text.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters`);
  }
  return text;
}

export function requireId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ValidationError(`${field} must be a valid id`);
  }
  return id;
}

export function memberNames(value) {
  if (!Array.isArray(value) || value.length < 2) {
    throw new ValidationError('a group needs at least 2 members');
  }
  if (value.length > LIMITS.maxMembers) {
    throw new ValidationError(`a group can have at most ${LIMITS.maxMembers} members`);
  }
  const names = value.map((name) => requireText(name, 'member name', LIMITS.memberName));
  const seen = new Set(names.map((n) => n.toLowerCase()));
  if (seen.size !== names.length) throw new ValidationError('member names must be unique');
  return names;
}

/** Throws unless every id belongs to this group's members. */
export function requireMembers(ids, members, field) {
  const valid = new Set(members.map((m) => m.id));
  for (const id of ids) {
    if (!valid.has(id)) throw new ValidationError(`${field} must be members of this group`);
  }
}
