"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminAd, AdminCategory, AdminProduct, AdminRound } from "@/types";

const PAGE_SIZE = 100;
const SEARCH_WAIT_MS = 350;
type List = { q: string; products: AdminProduct[]; total: number };

/** Дэлгүүрийн нүүрний бараа, ангилал, зар. Хайлт URL-д, зөвхөн барааг дахин татна. `visible` биш (бараа засаж буй) үед татахгүй. */
export function useStorefront(visible: boolean) {
  const [search] = useWorkspaceQuery("q", "", true);
  const q = search.trim();
  const [list, setList] = useState<List | null>(null);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [ads, setAds] = useState<AdminAd[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);
  const extras = useRef(false);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const [{ data, meta }, cats, banners] = await Promise.all([
        adminApi.products({ q: q || undefined, pageSize: PAGE_SIZE }),
        extras.current ? null : adminApi.categories(),
        extras.current ? null : adminApi.ads(),
      ]);
      if (request !== requests.current) return;
      loaded.current = q;
      setList({ q, products: data, total: meta?.total ?? data.length });
      if (cats && banners) {
        extras.current = true;
        setCategories(cats);
        setAds(banners);
      }
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    if (!visible || loaded.current === q) {
      last.current = q;
      return;
    }
    const current = requests;
    const typing = last.current !== null && last.current !== q;
    last.current = q;
    const timer = setTimeout(load, typing ? SEARCH_WAIT_MS : 0);
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: хайлтаа буцаахад картууд түгжээтэй үлдэнэ.
    return () => { clearTimeout(timer); current.current++; setLoading(false); };
  }, [q, load, visible]);

  /** Нэг гаргалтыг серверийн хариугаар солино: чагт бүрд 100 барааг дахин татахгүй. */
  const putRound = useCallback((productId: string, round: AdminRound) => {
    setList((prev) => prev && {
      ...prev,
      products: prev.products.map((product) => product.id !== productId ? product : {
        ...product,
        rounds: product.rounds.map((row) => (row.id === round.id ? { ...row, ...round } : row)),
        currentRound: product.currentRound?.id === round.id ? { ...product.currentRound, ...round } : product.currentRound,
      }),
    });
  }, []);
  const putAd = useCallback((ad: AdminAd) => setAds((prev) => prev?.map((row) => (row.id === ad.id ? ad : row)) ?? null), []);

  return { search, list, categories, ads, fresh: list?.q === q && !loading, error, load, putRound, putAd };
}
