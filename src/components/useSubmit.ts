"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiRequest } from "@/lib/client";

export interface SubmitState<T> {
  submitting: boolean;
  error: string | null;
  code: string | null;
  fields: Record<string, string>;
  data: T | null;
}

export function useSubmit<T = unknown>() {
  const router = useRouter();
  const [state, setState] = useState<SubmitState<T>>({
    submitting: false,
    error: null,
    code: null,
    fields: {},
    data: null,
  });
  const [pending, startTransition] = useTransition();

  const run = useCallback(
    async (
      path: string,
      options: {
        method?: string;
        body?: unknown;
        onSuccess?: (data: T) => void;
        refresh?: boolean;
      } = {},
    ): Promise<T | null> => {
      setState({ submitting: true, error: null, code: null, fields: {}, data: null });
      try {
        const data = await apiRequest<T>(path, { method: options.method ?? "POST", body: options.body });
        setState({ submitting: false, error: null, code: null, fields: {}, data });
        options.onSuccess?.(data);
        if (options.refresh !== false) startTransition(() => router.refresh());
        return data;
      } catch (error) {
        if (error instanceof ApiError) {
          setState({
            submitting: false,
            error: error.message,
            code: error.code,
            fields: error.fields ?? {},
            data: null,
          });
        } else {
          setState({
            submitting: false,
            error: "We could not reach the server. Check your connection and try again.",
            code: "NETWORK",
            fields: {},
            data: null,
          });
        }
        return null;
      }
    },
    [router],
  );

  return { ...state, pending, run, setState };
}
