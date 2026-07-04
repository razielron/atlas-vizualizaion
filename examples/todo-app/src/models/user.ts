export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export function displayName(user: User): string {
  return user.name || user.email;
}
