import { describe, expect, test } from "vitest";
import { parsePyFile } from "../src/scan/py.js";

describe("Python extraction", () => {
  test("extracts classes, methods, fields, and base classes", () => {
    const src = `from pydantic import BaseModel
from .db import session

class User(BaseModel):
    id: int
    email: str
    name: str

    def display(self):
        return self.name

def create_user(email):
    return User(email=email)
`;
    const f = parsePyFile("app/models.py", src);
    const user = f.symbols.find((s) => s.name === "User")!;
    expect(user.kind).toBe("class");
    expect(user.bases).toContain("BaseModel");
    expect(user.fields).toEqual(expect.arrayContaining(["id", "email", "name"]));
    expect(user.produces).toContain("display");
    expect(f.symbols.find((s) => s.name === "create_user")?.signals).toContain("factory-name");
    expect(f.imports.find((i) => i.source === "pydantic")?.external).toBe(true);
    expect(f.imports.find((i) => i.source === ".db")?.external).toBe(false);
  });

  test("detects FastAPI and Flask route decorators", () => {
    const src = `from fastapi import APIRouter
router = APIRouter()

@router.get("/items")
def list_items():
    return []

@app.route("/legacy", methods=["POST"])
def legacy():
    return "ok"
`;
    const f = parsePyFile("app/api.py", src);
    const routes = f.routes.map((r) => r.method + " " + r.routePath).sort();
    expect(routes).toContain("GET /items");
    expect(routes).toContain("POST /legacy");
  });
});
