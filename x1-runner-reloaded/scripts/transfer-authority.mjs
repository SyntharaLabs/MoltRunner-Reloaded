import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { setAuthority, AuthorityType, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");
const STATE_PDA = new PublicKey("5fM4qbbgmwKDysvFw1m4pt7mY6f611wYw4EH3UfxHx8v");

console.log("Transferring X1X mint authority to State PDA...");
console.log("X1X Mint:", X1X_MINT.toString());
console.log("State PDA:", STATE_PDA.toString());

const sig = await setAuthority(
  connection,
  wallet,
  X1X_MINT,
  wallet.publicKey,
  AuthorityType.MintTokens,
  STATE_PDA,
  [],
  { commitment: "confirmed" },
  TOKEN_PROGRAM_ID
);

console.log("Authority transferred:", sig);
console.log("\n✅ X1X mint authority is now the State PDA - only the game contract can mint X1X!");
