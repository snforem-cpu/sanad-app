import { Account, Client } from "appwrite";

const endpoint = "https://fra.cloud.appwrite.io/v1";
const projectId = "6b263b09001dc986c50a";

export const appwriteClient = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId);

export const appwriteAccount = new Account(appwriteClient);
