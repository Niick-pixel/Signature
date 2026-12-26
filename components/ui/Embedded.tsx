'use client';
import { createContext, useContext } from 'react';

/** A page shown inside a widget (Deep dives, Analytics → Time): its cards are dips in the widget's glass, never a card in a card. */
export const Embedded = createContext(false);
export function useCardClass(): string {
  return useContext(Embedded) ? 'lg-inset' : 'glass lg-card';
}
