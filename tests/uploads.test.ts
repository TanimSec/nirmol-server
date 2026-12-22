import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, signedIn, useDatabase } from "./helpers/app.js";

const upload = vi.hoisted(() => vi.fn());
vi.mock("cloudinary", () => ({ v2: { config: vi.fn(), uploader: { upload } } }));

useDatabase();

const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(64)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const webp = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1"), Buffer.alloc(64)]);
const saved = "https://res.cloudinary.com/test/image/upload/v1/nirmol/profile/a.png";

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ secure_url: saved });
});

describe("image uploads", () => {
  it.each([["png", png], ["jpg", jpg], ["webp", webp]])("accepts %s and returns its address", async (name, file) => {
    const { send } = await signedIn("CUSTOMER");
    const response = await send("post", "/api/uploads/waste").attach("image", file, `photo.${name}`);
    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({ url: saved });
    expect(upload.mock.calls[0]?.[1]).toMatchObject({ folder: "nirmol/waste" });
  });

  it("refuses a file that only pretends to be an image", async () => {
    const { send } = await signedIn("CUSTOMER");
    const response = await send("post", "/api/uploads/waste").attach(
      "image",
      Buffer.from("<svg onload=alert(1)>"),
      { filename: "photo.png", contentType: "image/png" },
    );
    expect(response.status).toBe(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it("refuses a large file, a missing file and two files", async () => {
    const { send } = await signedIn("CUSTOMER");
    const path = "/api/uploads/waste";
    const large = Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)]);
    expect((await send("post", path).attach("image", large, "a.png")).status).toBe(413);
    expect((await send("post", path)).status).toBe(400);
    expect((await send("post", path).attach("image", png, "a.png").attach("image", png, "b.png")).status).toBe(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it("allows each purpose only for its role", async () => {
    const people = {
      ADMIN: await signedIn("ADMIN"),
      OPERATOR: await signedIn("OPERATOR"),
      CUSTOMER: await signedIn("CUSTOMER"),
    };
    const allowed = { category: ["ADMIN"], waste: ["CUSTOMER"], proof: ["OPERATOR"], profile: Object.keys(people) };
    for (const [purpose, roles] of Object.entries(allowed)) {
      expect((await api.post(`/api/uploads/${purpose}`)).status).toBe(401);
      for (const [role, { send }] of Object.entries(people)) {
        const { status } = await send("post", `/api/uploads/${purpose}`).attach("image", png, "a.png");
        expect([purpose, role, status]).toEqual([purpose, role, roles.includes(role) ? 201 : 403]);
      }
    }
    expect((await people.ADMIN.send("post", "/api/uploads/anything")).status).toBe(404);
  });

  it("explains a storage failure without details", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    upload.mockRejectedValueOnce(new Error("Invalid api_key 12345"));
    const { send } = await signedIn("CUSTOMER");
    const response = await send("post", "/api/uploads/profile").attach("image", png, "a.png");
    expect(response.status).toBe(502);
    expect(JSON.stringify(response.body)).not.toContain("12345");
  });

  it("saves an uploaded profile picture and refuses an outside address", async () => {
    const { send } = await signedIn("OPERATOR");
    expect((await send("patch", "/api/me").send({ image: saved })).body.data.image).toBe(saved);
    for (const image of [
      "https://evil.test/a.png",
      "https://res.cloudinary.com/test/../attacker/image/upload/v1/nirmol/a.png",
      "https://res.cloudinary.com/test/image/upload/v1/nirmol/%2e%2e/a.png",
    ]) {
      expect((await send("patch", "/api/me").send({ image })).status).toBe(400);
    }
    expect((await send("patch", "/api/me").send({ image: null })).body.data.image).toBeNull();
  });
});
