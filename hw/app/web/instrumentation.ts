export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { migrate } = await import("./db/migrate");
    await migrate();
    const { startDispatcher } = await import("./dispatcher");
    startDispatcher();
  }
}
