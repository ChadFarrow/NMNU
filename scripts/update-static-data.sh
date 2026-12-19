#!/bin/bash

# Update Static Album Data
# Run this script when RSS feeds have been updated

echo "🚀 Updating static album data..."

# Read the feeds and write public/static-albums.json, as each build does
echo "📡 Reading the feeds..."
npx tsx scripts/build-rss-data.ts

if [ $? -eq 0 ]; then
    echo "✅ Successfully updated static album data"
    echo "📊 File size: $(ls -lh public/static-albums.json | awk '{print $5}')"
    echo "📅 Updated: $(date)"
else
    echo "❌ Failed to update static album data"
    exit 1
fi

echo ""
echo "🎉 Static data update complete!"
echo "💡 The app will now load much faster using the cached data."
echo ""
echo "📝 To update again in the future:"
echo "   ./scripts/update-static-data.sh"