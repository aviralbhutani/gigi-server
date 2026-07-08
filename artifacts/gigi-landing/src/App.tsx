import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

function Home() {
  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-black text-white">
      <div className="text-center max-w-md px-6">
        <div className="mx-auto mb-6 h-14 w-14 rounded-2xl bg-green-400 flex items-center justify-center text-black text-2xl font-extrabold">
          G
        </div>
        <h1 className="text-2xl font-bold">
          <span className="text-green-400">GiGi</span> — AI Meeting Agent
        </h1>
        <p className="mt-2 text-sm text-gray-400">
          Powered by ElevenLabs + Recall.ai
        </p>
        <a
          href="/dashboard"
          className="mt-8 inline-block rounded-lg bg-green-400 px-6 py-3 text-sm font-bold text-black hover:opacity-90 transition"
        >
          Open Dashboard →
        </a>
      </div>
    </div>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
