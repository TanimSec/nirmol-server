import { AreaModel } from "../../src/modules/catalog/area.model.js";
import { CategoryModel } from "../../src/modules/catalog/category.model.js";
import { CenterModel } from "../../src/modules/catalog/center.model.js";

let count = 0;

export const makeCategory = (fields: object = {}) =>
  CategoryModel.create({
    name: `Category ${++count}`,
    description: "Something people throw away",
    image: "/images/paper.jpg",
    pricePerKg: 10,
    ...fields,
  });

export const makeArea = (fields: object = {}) =>
  AreaModel.create({ name: `Area ${++count}`, city: "Dhaka North", ...fields });

export const makeCenter = (fields: object = {}) =>
  CenterModel.create({ name: `Center ${++count}`, address: "12 Test Road, Dhaka", ...fields });
