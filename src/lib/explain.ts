// Plain-English explanations for each check, for people new to Solana trading.
export const EXPLAIN: Record<string, string> = {
  mintAuthority: "The mint authority can create new tokens at any time. If it's still set, the creator could print more and dump them on you. Most honest launches give it up (revoke it).",
  freezeAuthority: "The freeze authority can lock any wallet's tokens so they can't be sold. If it's still set, you could buy and then be unable to sell.",
  token2022: "Newer Solana tokens can have extras built in. A 'permanent delegate' can move tokens out of your wallet, and a transfer fee takes a cut every time you buy or sell.",
  honeypot: "A honeypot lets you buy but stops you selling. CoinGecko flags tokens that behave like this.",
  liquidity: "Liquidity is the money in the pool that lets people trade. With little of it, a few sales crash the price, and whoever controls the pool can pull it.",
  age: "Brand-new pools have no track record. Many rugs happen in the first hour.",
  volumeToLiquidity: "Daily trading compared with the money in the pool. Very high numbers often mean bots trading back and forth to look busy. Very low means nobody is interested.",
  sellersToBuyers: "How many different wallets sold compared with how many bought in the last hour. Far more sellers means people are heading for the exit.",
  buysPerBuyer: "When a handful of wallets make hundreds of buys, it's usually bots faking demand to pull people in.",
  top10: "How much of the supply the 10 biggest wallets hold, not counting the pool itself. If a few wallets hold most of it, they can crash the price by selling.",
  topHolder: "The biggest single wallet's share, not counting the pool. One wallet with a big share can dump on everyone else.",
  developer: "How much the wallet that created the token still holds. A large share means the creator can sell into your buy.",
  liquidityLock:
    "When a pool is created, its LP tokens are a claim on the money in it. If they were burned, nobody can take that money out. If someone still holds them, they can withdraw the liquidity at any moment and leave holders unable to sell. Bonding-curve launchpads have no LP tokens at all.",
};
