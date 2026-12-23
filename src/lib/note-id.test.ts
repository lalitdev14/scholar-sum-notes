import { expect, test } from "bun:test";
import { z } from "zod";
import { noteIdFor } from "./note-id";

test("the same student and class always give the same valid id, others a different one", async () => {
  const id = await noteIdFor("u1", "c1");
  expect(z.string().uuid().safeParse(id).success).toBe(true);
  expect(await noteIdFor("u1", "c1")).toBe(id);
  expect(await noteIdFor("u1", "c2")).not.toBe(id);
  expect(await noteIdFor("u2", "c1")).not.toBe(id);
});
