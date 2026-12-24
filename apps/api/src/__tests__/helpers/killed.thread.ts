/** Ends its process the way the system does when memory runs out. */
process.kill(process.pid, "SIGKILL");
