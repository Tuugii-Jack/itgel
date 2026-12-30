"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminCategory, AdminProduct } from "@/types";

const PAGE_SIZE = 30;
const SEARCH_WAIT_MS = 350;
type List = { key: string; rows: AdminProduct[]; page: number; pages: number; total: number };
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/** Каталогийн жагсаалт. Хайлт, ангилал URL-д. `visible` биш (маягт нээлттэй) үед татахгүй. */
export function useAdminProducts(visible: boolean) {
  const [q] = useWorkspaceQuery("q", "", true);
  const [category] = useWorkspaceQuery("category");
  const key = JSON.stringify([q.trim().slice(0, 100), category]);

  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);

  const fetchPage = useCallback((page: number) => {
    const [text, wanted] = JSON.parse(key) as [string, string];
    return adminApi.products({ category: wanted || undefined, q: text || undefined, page, pageSize: PAGE_SIZE, view: "templates", sort: "name" });
  }, [key]);

  const load = useCallback(async () => {
    const request = ++requests.current;
    // Дахин татаж байхад маягт нээгдвэл хариуг хаяна: буцаж ирэхэд хуучин жагсаалтад итгэхгүй.
    if (loaded.current === key) loaded.current = null;
    setLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(1);
      if (request !== requests.current) return;
      loaded.current = key;
      setList({ key, rows: data, page: 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [fetchPage, key]);

  const loadMore = async () => {
    if (!list) return;
    const request = requests.current;
    setError(null);
    try {
      const { data, meta } = await fetchPage(list.page + 1);
      if (request !== requests.current) return;
      const known = new Set(list.rows.map((row) => row.id));
      setList({ key, rows: [...list.rows, ...data.filter((row) => !known.has(row.id))], page: list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    }
  };

  // Хайж бичих бүрд хүсэлт явуулахгүй. Ангилал солиход хүлээхгүй.
  useEffect(() => {
    if (!visible) return;
    if (loaded.current === key) {
      last.current = key;
      return;
    }
    const current = requests;
    const typing = last.current !== null && JSON.parse(last.current)[0] !== JSON.parse(key)[0];
    last.current = key;
    const timer = setTimeout(load, typing ? SEARCH_WAIT_MS : 0);
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: эс тэгвэл шүүлтээ буцаахад мөрүүд түгжээтэй үлдэнэ.
    return () => { clearTimeout(timer); current.current++; setLoading(false); };
  }, [key, load, visible]);

  /** Маягт хаагдаад жагсаалт гарч ирэхэд шинэчлэгдэнэ. */
  const forget = useCallback(() => { loaded.current = null; }, []);

  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const loadCategories = useCallback(async () => {
    setCategoryError(null);
    try {
      setCategories(await adminApi.categories());
    } catch (e) {
      setCategoryError(message(e));
    }
  }, []);
  useEffect(() => deferEffect(() => { void loadCategories(); }), [loadCategories]);

  return { list, fresh: list?.key === key && !loading, loading, error, load, loadMore, forget, filters: { q, category }, categories, categoryError, loadCategories };
}
