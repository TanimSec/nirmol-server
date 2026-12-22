// Vercel's entry point. It finds an Express app by this import, then runs the output of npm run build.
import "express";

export { default } from "./dist/app.js";
