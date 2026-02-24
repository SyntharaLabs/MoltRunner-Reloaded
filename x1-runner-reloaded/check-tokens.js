const { Connection, PublicKey } = require("@solana/web3.js");

const conn = new Connection("https://rpc.testnet.x1.xyz", "confirmed");

const AGI_MINT = "FuDzVmVQYgZZ97hoG6AJHNYpF4ALiCxE9oXwoztG5LNG";
const X1X_MINT = "6BdhdJZhCaNTVEWKB1z9dQ8bdMUUUuBRaMkmen42j9SL";
const STATE_PDA = "6Xjw3Nf41LkF3X1BrLuW5DPqVfD6v5XLe34rUxa6vatw";
const WALLET = "8QXh51FB7qU9zo43VwVP9F6t2i1SwcfEwWAf6XBjggHX";

async function check() {
  const agiMint = await conn.getAccountInfo(new PublicKey(AGI_MINT));
  const x1xMint = await conn.getAccountInfo(new PublicKey(X1X_MINT));
  const state = await conn.getAccountInfo(new PublicKey(STATE_PDA));
  
  console.log("AGI Mint owner:", agiMint?.owner.toString());
  console.log("X1X Mint owner:", x1xMint?.owner.toString());
  console.log("State PDA owner:", state?.owner.toString());
  
  const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  
  console.log("\nAGI uses standard Token:", agiMint?.owner.toString() === TOKEN_PROGRAM);
  console.log("X1X uses standard Token:", x1xMint?.owner.toString() === TOKEN_PROGRAM);
  
  // Check session PDA
  const [sessionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("session"), new PublicKey(STATE_PDA).toBuffer(), new PublicKey(WALLET).toBuffer()],
    new PublicKey("BtEdQBkQQMs1u1wFaMutrzVu54FyQrVWaRf2qpbxWqi4")
  );
  console.log("\nSession PDA:", sessionPda.toString());
  const session = await conn.getAccountInfo(sessionPda);
  console.log("Session exists:", !!session);
  
  if (session) {
    const data = session.data;
    // Skip 8-byte discriminator
    const player = new PublicKey(data.slice(8, 40));
    const startSlot = data.readBigUInt64LE(40);
    const lastClaimSlot = data.readBigUInt64LE(48);
    const claimed = data[56] === 1;
    const bump = data[57];
    
    console.log("Session player:", player.toString());
    console.log("Session start slot:", startSlot.toString());
    console.log("Session last claim slot:", lastClaimSlot.toString());
    console.log("Session claimed:", claimed);
    console.log("Session bump:", bump);
  }
  
  // Check state data
  if (state) {
    const data = state.data;
    const authority = new PublicKey(data.slice(8, 40));
    const agiMintStored = new PublicKey(data.slice(40, 72));
    const x1xMintStored = new PublicKey(data.slice(72, 104));
    
    console.log("\nState authority:", authority.toString());
    console.log("State AGI mint:", agiMintStored.toString());
    console.log("State X1X mint:", x1xMintStored.toString());
    console.log("AGI mint matches:", agiMintStored.toString() === AGI_MINT);
    console.log("X1X mint matches:", x1xMintStored.toString() === X1X_MINT);
  }
}

check().catch(console.error);
