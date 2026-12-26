export type Role = "member" | "admin" | "owner";

export type Identity = {
  userId: string;
  orgId: string;
  role: Role;
};
