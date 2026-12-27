import { createFileRoute } from "@tanstack/react-router";
import { App } from "~/components/app";

// Everything on the page comes from the browser's own copy of the diary, so the server draws nothing.
export const Route = createFileRoute("/")({ component: App, ssr: false });
