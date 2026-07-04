import express from "express";
import { useTodoStore } from "../store/todoStore";

export const router = express.Router();

router.get("/todos", (_req, res) => {
  res.json(useTodoStore.getState().todos);
});

router.post("/todos", (req, res) => {
  useTodoStore.getState().addTodo(req.body.text);
  res.status(201).end();
});
