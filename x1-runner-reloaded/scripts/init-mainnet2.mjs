import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram } from "@solana/web3.js";
import fs from "fs";
import path from "path";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");
const walletPath = path.join(process.env.HOME, ".config/solana/x1-wallet.json");
const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf-8"))));

const PROGRAM_ID = new PublicKey("BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4");
const AGI_MINT = new PublicKey("7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER");
const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");

console.log("Initializing state on mainnet...");

const [statePda, stateBump] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), AGI_MINT.toBuffer(), X1X_MINT.toBuffer()],
  PROGRAM_ID
);

console.log("State PDA:", statePda.toString());
console.log("State bump:", stateBump);

// Build instruction data - same as testnet but let me verify
const burnPerJump = BigInt(100_000_000);
const mintPerJump = BigInt(1_000_000_000);
const maxSupply = BigInt("18400000000000000000");
const curveStartBurn = BigInt(100_000_000_000_000);
const minRateScaled = BigInt(3000);

const data = Buffer.alloc(8 + 8 * 5);
data.set([175, 175, 109, 31, 13, 152, 155, 237], 0);
data.writeBigUInt64LE(burnPerJump, 8);
data.writeBigUInt64LE(mintPerJump, 16);
data.writeBigUInt64LE(maxSupply, 24);
data.writeBigUInt64LE(curveStartBurn, 32);
data.writeBigUInt64LE(minRateScaled, 40);

console.log("Instruction data:", Buffer.from(data).toString('hex'));

const ix = new TransactionInstruction({
  programId: PROGRAM_ID,
  keys: [
    { pubkey: statePda, isSigner: false, isWritable: true },
    { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
    { pubkey: AGI_MINT, isSigner: false, isWritable: false },
    { pubkey: X1X_MINT, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ],
  data,
});

const tx = new Transaction().add(ix);
tx.feePayer = wallet.publicKey;
const { blockhash } = await connection.getLatestBlockhash();
tx.recentBlockhash = blockhash;

try {
  const sim = await connection.simulateTransaction(tx);
  console.log("Simulation result:", JSON.stringify(sim.value, null, 2));
} catch (e) {
  console.error("Simulation error:", e);
}
