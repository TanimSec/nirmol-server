import { AreaModel } from "../../src/modules/catalog/area.model.js";
import { CategoryModel, STREAM_COLORS } from "../../src/modules/catalog/category.model.js";
import { CenterModel } from "../../src/modules/catalog/center.model.js";

type Stream = (typeof STREAM_COLORS)[number];

const categories: [Stream, string, number, string, string[]][] = [
  ["paper", "Paper", 12, "Cardboard, newspapers, books and office paper, kept dry and flat.", ["Cartons", "Newspapers", "Notebooks", "Office paper"]],
  ["metal", "Metal", 18, "Drink cans, food tins, foil trays and small household scrap.", ["Drink cans", "Food tins", "Foil trays", "Wire"]],
  ["glass", "Glass", 14, "Bottles, jars and broken glass, wrapped so nobody gets cut.", ["Bottles", "Jars", "Broken panes"]],
  ["plastic", "Plastic", 15, "Water bottles, containers and clean packaging film.", ["PET bottles", "Food tubs", "Packaging film", "Buckets"]],
  ["ewaste", "E-waste", 40, "Phones, chargers, circuit boards and small broken appliances.", ["Phones", "Cables", "Keyboards", "Small appliances"]],
  ["organic", "Organic", 8, "Kitchen scraps, vegetable peel and garden cuttings for compost.", ["Vegetable peel", "Leftovers", "Leaves"]],
];

const areas: [string, string, string][] = [
  ["Dhanmondi", "Dhaka South", "Road 1 to Road 32 and Satmasjid Road."],
  ["Motijheel", "Dhaka South", "Offices and homes around Shapla Square."],
  ["Wari", "Dhaka South", "Wari, Rankin Street and Narinda."],
  ["Lalmatia", "Dhaka North", "Blocks A to G."],
  ["Mohammadpur", "Dhaka North", "Town Hall, Iqbal Road and Tajmahal Road."],
  ["Mirpur", "Dhaka North", "Sections 1, 2, 6, 10 and 12."],
  ["Gulshan", "Dhaka North", "Gulshan 1 and Gulshan 2."],
  ["Banani", "Dhaka North", "Blocks A to K and Kemal Ataturk Avenue."],
  ["Uttara", "Dhaka North", "Sectors 1 to 14."],
  ["Bashundhara", "Dhaka North", "Residential area, blocks A to J."],
];

const centers: [string, string, Stream[]][] = [
  ["Tejgaon Sorting Center", "Tejgaon Industrial Area, Dhaka", ["paper", "plastic", "metal"]],
  ["Keraniganj Plastic Works", "Hasnabad, Keraniganj, Dhaka", ["plastic"]],
  ["Tongi Glass and Metal Yard", "BSCIC Industrial Area, Tongi, Gazipur", ["glass", "metal"]],
  ["Matuail Compost Plant", "Matuail, Demra, Dhaka", ["organic"]],
  ["Ashulia E-waste Unit", "Jamgora, Ashulia, Savar", ["ewaste"]],
];

/** Adds what is missing by name. Anything an admin already created or edited stays as it is. */
export async function seedCatalog() {
  for (const [streamColor, name, pricePerKg, description, acceptedExamples] of categories) {
    if (await CategoryModel.exists({ name })) continue;
    const image = `/images/${streamColor}.jpg`;
    await CategoryModel.create({ streamColor, name, pricePerKg, description, acceptedExamples, image });
  }
  for (const [name, city, description] of areas) {
    if (!(await AreaModel.exists({ name, city }))) await AreaModel.create({ name, city, description });
  }
  const saved = await CategoryModel.find();
  for (const [name, address, streams] of centers) {
    if (await CenterModel.exists({ name })) continue;
    const acceptedCategories = saved
      .filter((category) => streams.includes(category.streamColor))
      .map((category) => category._id);
    await CenterModel.create({ name, address, acceptedCategories });
  }
}
