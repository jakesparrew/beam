/** The one Auth.js instance: its routes (`/api/auth/*`) and the server-side start of a Google sign-in. */
import "server-only";
import NextAuth from "next-auth";
import { buildAuthConfig } from "./auth-config";

export const { handlers, signIn } = NextAuth((request) => buildAuthConfig(request));
