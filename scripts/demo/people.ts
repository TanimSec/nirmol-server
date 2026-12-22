import { getAuth } from "../../src/lib/auth.js";
import { createStaffAccount } from "../../src/modules/users/staff.service.js";
import { UserModel, type UserDoc } from "../../src/modules/users/user.model.js";

export const DEMO_CUSTOMER = "customer@nirmolbd.com";
export const DEMO_OPERATOR = "operator@nirmolbd.com";

const operators = [
  ["Rafiq Hasan", DEMO_OPERATOR, "+8801711000001"],
  ["Shirin Akter", "shirin.operator@nirmolbd.com", "+8801711000002"],
  ["Jamal Uddin", "jamal.operator@nirmolbd.com", "+8801711000003"],
] as const;

const customers = [
  ["Nusrat Jahan", DEMO_CUSTOMER, "+8801811000001"],
  ["Tareq Rahman", "tareq.demo@nirmolbd.com", "+8801811000002"],
  ["Farhana Islam", "farhana.demo@nirmolbd.com", "+8801811000003"],
  ["Imran Chowdhury", "imran.demo@nirmolbd.com", "+8801811000004"],
  ["Sadia Karim", "sadia.demo@nirmolbd.com", "+8801811000005"],
  ["Arif Mahmud", "arif.demo@nirmolbd.com", "+8801811000006"],
] as const;

/** The first person in each list is the one whose login is handed out. */
export async function seedPeople(password: string) {
  const find = async (email: string) => {
    const user = await UserModel.findOne({ email });
    if (!user) throw new Error(`${email} was not created`);
    return user;
  };

  const savedOperators: UserDoc[] = [];
  for (const [name, email, phone] of operators) {
    if (!(await UserModel.exists({ email }))) {
      await createStaffAccount({ name, email, phone, password, role: "OPERATOR", mustChangePassword: false });
    }
    savedOperators.push(await find(email));
  }

  const savedCustomers: UserDoc[] = [];
  for (const [name, email, phone] of customers) {
    if (!(await UserModel.exists({ email }))) {
      await getAuth().api.signUpEmail({ body: { name, email, phone, password } });
    }
    savedCustomers.push(await find(email));
  }
  return { operators: savedOperators, customers: savedCustomers };
}
