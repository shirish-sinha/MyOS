import { useState, useCallback, useEffect } from 'react';
import type { PageId } from '../types';

export function useNavigation(initialPage: PageId = 'dashboard') {
  // Determine initial page from URL pathname if present
  const pathname = typeof window !== 'undefined' ? window.location.pathname.replace(/^\//, '') : '';
  const validPages: PageId[] = ['dashboard', 'tasks', 'projects', 'focus', 'habits', 'review', 'settings', 'intelligence'];
  const initialFromUrl = validPages.includes(pathname as PageId) ? (pathname as PageId) : initialPage;
  const [activePage, setActivePage] = useState<PageId>(initialFromUrl);

  // Sync navigation with browser history
  const navigateTo = useCallback((page: PageId) => {
    setActivePage(page);
    window.history.pushState({}, '', `/${page}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Listen for back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname.replace(/^\//, '');
      if (validPages.includes(path as PageId)) {
        setActivePage(path as PageId);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return { activePage, navigateTo };
}
