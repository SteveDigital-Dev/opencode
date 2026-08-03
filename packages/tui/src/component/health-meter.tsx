import { useSync } from "../context/sync";
import { useTheme } from "../context/theme";
import { useEvent } from "../context/event";
import { createMemo, createSignal, onMount, onCleanup } from "solid-js";
import { Box, Text } from "@opentui/core";

interface ProviderUsage {
  providerID: string;
  providerName: string;
  tokens: {
    input: number;
    output: number;
    reasoning: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  requestCount: number;
}

const FREE_TIER_LIMITS: Record<string, { dailyTokens: number; dailyCost: number }> = {
  "opencode": { dailyTokens: 1_000_000, dailyCost: 10.00 },
  "opencode-go": { dailyTokens: 1_000_000, dailyCost: 10.00 },
  "anthropic": { dailyTokens: 100_000, dailyCost: 5.00 },
  "openai": { dailyTokens: 200_000, dailyCost: 5.00 },
  "openrouter": { dailyTokens: 10_000_000, dailyCost: 0 },
};

function getProviderKey(providerID: string): string {
  if (providerID.includes("anthropic")) return "anthropic";
  if (providerID.includes("openai")) return "openai";
  if (providerID.includes("opencode") && !providerID.includes("go")) return "opencode";
  if (providerID.includes("opencode-go")) return "opencode-go";
  if (providerID.includes("openrouter")) return "openrouter";
  return providerID;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function formatCost(c: number): string {
  if (c >= 1) return `$${c.toFixed(2)}`;
  if (c >= 0.01) return `$${c.toFixed(3)}`;
  return `$${c.toFixed(4)}`;
}

export function HealthMeter() {
  const sync = useSync();
  const event = useEvent();
  const { theme } = useTheme();

  const [usage, setUsage] = createSignal<Map<string, ProviderUsage>>(new Map());

  // Listen for session.next.step.ended events to track usage incrementally
  onMount(() => {
    const unsub = event.subscribe((evt) => {
      if (evt.type === "session.next.step.ended") {
        const { assistantMessageID, cost, tokens, provider: providerID } = evt.properties;
        if (cost === undefined || !tokens) return;

        setUsage(prev => {
          const next = new Map(prev);
          const key = getProviderKey(providerID);
          const provider = sync.data.provider.find(p => p.id === providerID);
          const name = provider?.name ?? providerID;
          
          const existing = next.get(key) ?? {
            providerID: key,
            providerName: name,
            tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            cost: 0,
            requestCount: 0,
          };

          existing.tokens.input += tokens.input ?? 0;
          existing.tokens.output += tokens.output ?? 0;
          existing.tokens.reasoning += tokens.reasoning ?? 0;
          existing.tokens.cacheRead += tokens.cache?.read ?? 0;
          existing.tokens.cacheWrite += tokens.cache?.write ?? 0;
          existing.tokens.total = existing.tokens.input + existing.tokens.output + existing.tokens.reasoning;
          existing.cost += cost ?? 0;
          existing.requestCount += 1;
          
          next.set(key, existing);
          return next;
        });
      }
    });
    onCleanup(unsub);
  });

  // Initial bootstrap from existing messages
  const bootstrapped = createMemo(() => {
    const map = new Map<string, ProviderUsage>();
    const providers = new Map(sync.data.provider.map(p => [p.id, p]));

    for (const session of sync.data.session) {
      const messages = sync.data.message[session.id] ?? [];
      for (const message of messages) {
        if (message.type === "assistant" && message.cost !== undefined && message.tokens) {
          const provider = providers.get(message.providerID);
          const key = getProviderKey(message.providerID);
          const name = provider?.name ?? message.providerID;
          
          const existing = map.get(key) ?? {
            providerID: key,
            providerName: name,
            tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            cost: 0,
            requestCount: 0,
          };

          existing.tokens.input += message.tokens.input ?? 0;
          existing.tokens.output += message.tokens.output ?? 0;
          existing.tokens.reasoning += message.tokens.reasoning ?? 0;
          existing.tokens.cacheRead += message.tokens.cache?.read ?? 0;
          existing.tokens.cacheWrite += message.tokens.cache?.write ?? 0;
          existing.tokens.total = existing.tokens.input + existing.tokens.output + existing.tokens.reasoning;
          existing.cost += message.cost ?? 0;
          existing.requestCount += 1;
          
          map.set(key, existing);
        }
      }
    }
    return map;
  });

  // Merge bootstrap with incremental updates
  const mergedUsage = createMemo(() => {
    const boot = bootstrapped();
    const inc = usage();
    const merged = new Map<string, ProviderUsage>();

    // Start with bootstrap
    for (const [key, value] of boot) {
      merged.set(key, { ...value });
    }

    // Add incremental updates (they should not overlap with bootstrap if we track message IDs)
    for (const [key, value] of inc) {
      const existing = merged.get(key);
      if (existing) {
        existing.tokens.input += value.tokens.input;
        existing.tokens.output += value.tokens.output;
        existing.tokens.reasoning += value.tokens.reasoning;
        existing.tokens.cacheRead += value.tokens.cacheRead;
        existing.tokens.cacheWrite += value.tokens.cacheWrite;
        existing.tokens.total += value.tokens.total;
        existing.cost += value.cost;
        existing.requestCount += value.requestCount;
      } else {
        merged.set(key, { ...value });
      }
    }

    return Array.from(merged.values()).sort((a, b) => b.cost - a.cost);
  });

  const providers = mergedUsage();
  if (providers.length === 0) return null;

  return (
    <Box flexDirection="column" paddingTop={1} marginTop={1} borderTop={["─"]} borderColor={theme.border}>
      <Text fg={theme.textMuted} bold>FREE TIER HEALTH</Text>
      <Box flexDirection="column" gap={0} marginTop={1}>
        {providers.map((p) => {
          const limit = FREE_TIER_LIMITS[p.providerID];
          const percent = limit ? Math.min(100, (p.tokens.total / limit.dailyTokens) * 100) : 0;
          const isWarning = percent >= 75;
          const isDanger = percent >= 95;
          const barColor = isDanger ? theme.error : isWarning ? theme.warning : theme.success;
          const barWidth = 10;
          const filled = Math.round((barWidth * percent) / 100);
          const bar = "█".repeat(filled) + "░".repeat(barWidth - filled);

          return (
            <Box key={p.providerID} flexDirection="column" gap={0}>
              <Box flexDirection="row" gap={1}>
                <Text fg={theme.text} width={12}>{p.providerName}</Text>
                <Text fg={barColor}>{bar}</Text>
                <Text fg={isDanger ? theme.error : isWarning ? theme.warning : theme.textMuted} width={6}>
                  {percent.toFixed(0)}%
                </Text>
              </Box>
              <Box flexDirection="row" gap={2} paddingLeft={13}>
                <Text fg={theme.textMuted}>{formatNumber(p.tokens.total)} tokens</Text>
                {limit && <Text fg={theme.textMuted}>{formatNumber(limit.dailyTokens - p.tokens.total)} left</Text>}
                <Text fg={theme.textMuted}>{formatCost(p.cost)}</Text>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}