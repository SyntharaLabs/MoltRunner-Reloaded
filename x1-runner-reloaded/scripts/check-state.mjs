import { Connection, PublicKey } from "@solana/web3.js";

const connection = new Connection("https://rpc.mainnet.x1.xyz", "confirmed");

const PROGRAM_ID = new PublicKey("BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4");
const AGI_MINT = new PublicKey("7SXmUpcBGSAwW5LmtzQVF9jHswZ7xzmdKqWa4nDgL3ER");
const X1X_MINT = new PublicKey("FBbsu9yUn4R8fe5Ai7FyrspvkALZv9X4A4EYnqsM5ZMd");

const [statePda] = PublicKey.findProgramAddressSync(
  [Buffer.from("state"), AGI_MINT.toBuffer(), X1X_MINT.toBuffer()],
  PROGRAM_ID
);

console.log("State PDA:", statePda.toString());

const info = await connection.getAccountInfo(statePda);
if (info) {
  console.log("State exists! Owner:", info.owner.toString());
  console.log("Data length:", info.data.length);
} else {
  console.log("State does not exist");
}

// Also check program
const programInfo = await connection.getAccountInfo(PROGRAM_ID);
console.log("\nProgram exists:", !!programInfo);
if (programInfo) {
  console.log("Program executable:", programInfo.executable);
}
