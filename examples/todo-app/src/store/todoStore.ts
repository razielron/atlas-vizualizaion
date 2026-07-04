import { create } from "zustand";
import { notifyCreated } from "../services/notify";

export interface Todo {
  id: string;
  text: string;
  done: boolean;
}

interface TodoState {
  todos: Todo[];
  filter: "all" | "active" | "done";
  addTodo: (text: string) => void;
  toggle: (id: string) => void;
  clearDone: () => void;
}

export const useTodoStore = create<TodoState>((set) => ({
  todos: [],
  filter: "all",
  addTodo: (text) => {
    notifyCreated(text);
    set((s) => ({ todos: [...s.todos, { id: String(s.todos.length + 1), text, done: false }] }));
  },
  toggle: (id) =>
    set((s) => ({ todos: s.todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) })),
  clearDone: () => set((s) => ({ todos: s.todos.filter((t) => !t.done) })),
}));
